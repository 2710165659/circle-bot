import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

export class ModelStore {
  models = []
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

  async webSettings() {
    try {
      const settings = JSON.parse(await readFile(join(this.data, 'config', 'mcp.json'), 'utf8'))
      return settings.deepSeek
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  async refresh() {
    let entries
    try { entries = JSON.parse(await readFile(join(this.data, 'config', 'ai.json'), 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error; entries = [] }
    entries = entries.filter(model => model.apiKey && model.model)
    this.models = entries
    return entries
  }

  selection(path) {
    const workspace = path && this.workspaces.find(item => resolve(item.path) === resolve(path))
    const id = this.settings.overrides.find(item => workspace && item.workspaceId === workspace.workspaceId)?.modelId || this.settings.defaultModel || this.models[0]?.id
    const model = this.models.find(item => item.id === id)
    if (!model) throw new Error('Select an available default model or update the workspace assignment.')
    return { provider: `circle-${model.id}`, model: model.model, ...(model.reasoning && model.reasoning !== 'off' ? { reasoningEffort: model.reasoning } : {}) }
  }

  save(input) {
    const operation = this.writes.then(async () => {
      await this.refresh()
      if (!input || typeof input.defaultModel !== 'string' || !Array.isArray(input.overrides)) throw new Error('模型设置格式错误。')
      const valid = id => this.models.some(model => model.id === id)
      if (!valid(input.defaultModel)) throw new Error('请选择可用的默认模型。')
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
    return { ...this.settings, defaultModel: this.settings.defaultModel || this.models[0]?.id || '', workspaces: this.workspaces, models: this.models.map(({ id, name, model, protocol }) => ({ id, name: name || model, model, protocol })) }
  }
}
