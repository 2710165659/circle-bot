import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

export class ModelStore {
  models = []
  bots = []
  workspaces = []
  settings = { defaultModel: '', overrides: [] }
  writes = Promise.resolve()

  constructor(data, home) {
    if (!data || !home) throw new Error('CIRCLE_DATA_DIR and DSH_HOME are required.')
    this.data = resolve(data)
    this.home = resolve(home)
    this.file = join(this.home, 'circle-bot', 'models.json')
  }

  async load() {
    try { this.settings = JSON.parse(await readFile(this.file, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
    await this.refresh()
  }

  async config(name) {
    try { return JSON.parse(await readFile(join(this.data, 'config', name), 'utf8')) }
    catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  async webSettings() {
    return (await this.config('mcp.json'))?.deepSeek
  }

  async refresh() {
    const [entries, bots] = await Promise.all([this.config('ai.json'), this.config('bots.json')])
    this.models = (entries ?? []).filter(model => model.apiKey && model.model)
    this.bots = bots?.entries ?? []
    return this.models
  }

  circleModel(path) {
    const match = path && /^(group|private)-\d+-([^/\\]+)$/.exec(relative(join(this.home, 'chat'), path))
    let entry
    if (match) {
      const [, kind, target] = match
      const field = kind === 'group' ? 'groups' : 'people'
      entry = this.bots.find(item => !item.builtin && item[field].includes(target)) ?? this.bots.find(item => item.id === kind)
    } else {
      entry = this.bots.find(item => item.builtin && item.enabled)
    }
    if (entry?.enabled && this.models.some(model => model.id === entry.modelId)) return entry.modelId
    return this.models[0]?.id
  }

  selection(path) {
    const workspace = path && this.workspaces.find(item => resolve(item.path) === resolve(path))
    const override = workspace && this.settings.overrides.find(item => item.workspaceId === workspace.workspaceId)
    const id = override?.modelId || this.settings.defaultModel || this.circleModel(path)
    const model = this.models.find(item => item.id === id)
    if (!model) throw new Error('Select an available default model or update the workspace assignment.')
    return { provider: `circle-${model.id}`, model: model.model, ...(model.reasoning && model.reasoning !== 'off' ? { reasoningEffort: model.reasoning } : {}) }
  }

  save(input) {
    const operation = this.writes.then(async () => {
      await this.refresh()
      if (!input || typeof input.defaultModel !== 'string' || !Array.isArray(input.overrides)) throw new Error('模型设置格式错误。')
      const valid = id => this.models.some(model => model.id === id)
      if (input.defaultModel && !valid(input.defaultModel)) throw new Error('请选择可用的默认模型。')
      const keys = new Set()
      const overrides = input.overrides.map(item => {
        if (!item || !this.workspaces.some(workspace => workspace.workspaceId === item.workspaceId) || !valid(item.modelId)) throw new Error('请选择有效的工作区和模型。')
        const key = item.workspaceId
        if (keys.has(key)) throw new Error('同一会话只能配置一个模型。')
        keys.add(key)
        return { workspaceId: item.workspaceId, modelId: item.modelId }
      })
      const settings = { defaultModel: input.defaultModel, overrides }
      await mkdir(resolve(this.file, '..'), { recursive: true })
      const temporary = `${this.file}.${randomUUID()}.tmp`
      await writeFile(temporary, JSON.stringify(settings), { mode: 0o600 })
      await rename(temporary, this.file)
      this.settings = settings
    })
    this.writes = operation.catch(() => {})
    return operation
  }

  snapshot() {
    const workspaces = this.workspaces.map(item => ({ ...item, circleModel: this.circleModel(item.path) }))
    const models = this.models.map(({ id, name, model, protocol }) => ({ id, name: name || model, model, protocol }))
    return { ...this.settings, workspaces, models }
  }
}
