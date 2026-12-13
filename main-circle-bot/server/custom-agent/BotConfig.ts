import { dataDirectory } from '../config/paths.js'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { writeConfig } from './writeConfig.js'
import type { AIConfig } from './AIConfig.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'
import { mcpToolKey } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { qqTools, historyImageToolName } from '../mcps/qqbot-mcp-bridge/tools.js'
import { defaultPrompts } from '../../shared/defaultPrompts.js'
import { defaultMessageTrigger, messageTriggerError } from '../../shared/MessageTrigger.js'

const triggerSchema = z.object({
  mode: z.enum(['all', 'mention', 'keyword', 'regex']),
  keywords: z.string().max(4000),
  pattern: z.string().max(4000),
}).superRefine((trigger, context) => {
  const message = messageTriggerError(trigger)
  if (message) context.addIssue({ code: 'custom', message })
})

const id = z.string().regex(/^[\w-]{1,80}$/)
const schema = z.object({
  version: z.literal(1),
  entries: z.array(z.object({
    id, name: z.string().trim().min(1).max(100), enabled: z.boolean(), builtin: z.boolean(),
    kind: z.enum(['group', 'private', 'custom']), groups: z.array(z.string()), people: z.array(z.string()),
    prompt: z.string().max(32000), modelId: id.nullable(), tools: z.array(z.string()),
    skills: z.array(z.uuid()).default([]),
    commands: z.array(z.enum(['new', 'compact', 'stop'])),
    trigger: triggerSchema.default(defaultMessageTrigger),
  })),
})

export type BotEntry = z.infer<typeof schema>['entries'][number]

export class BotConfig {
  readonly file: string

  constructor(private readonly directory = dataDirectory) {
    this.file = resolve(directory, 'config', 'bots.json')
  }
  entries: BotEntry[] = []

  async load(aiConfig: AIConfig, mcpConfig: MCPConfig, skillLibrary?: SkillLibrary) {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      this.entries = schema.parse(saved).entries
      if (skillLibrary) {
        const available = new Set((await skillLibrary.list()).map(skill => skill.id))
        this.entries = this.entries.map(entry => ({ ...entry, skills: entry.skills.filter(id => available.has(id)) }))
      }
      return
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    const modelId = aiConfig.entries[0]?.id ?? null
    const tools = [...qqTools.map(tool => mcpToolKey('qq', tool.name)), mcpToolKey('qq', historyImageToolName)]
    const file = resolve(this.directory, 'config', 'conversations.json')
    let legacy: Record<string, any> = {}
    let groups: Array<{ id: string; name: string; groups: string[]; people: string[] }> = []
    try {
      legacy = JSON.parse(await readFile(file, 'utf8'))
      groups = legacy.groups ?? []
    } catch {}
    const promptFor = (id: string) => legacy.prompts?.[id] ?? (id === 'group' ? defaultPrompts.group : legacy.prompts?.private ?? defaultPrompts.private)
    const toolsFor = (id: string) => [...new Set(tools.filter(key => (legacy.tools?.[key] ?? ['group', 'private']).includes(id)).map(key => key === 'mcp:qq/qq_history_images' ? mcpToolKey('qq', historyImageToolName) : key))]
    const commandsFor = (id: string) => (['new', 'compact', 'stop'] as const).filter(command => (legacy.commands?.[command] ?? ['group', 'private']).includes(id))
    const fallback = (kind: 'group' | 'private') => {
      const previous = groups.find(group => group.id === kind)
      return { id: kind, name: kind === 'group' ? '兜底群聊' : '兜底私聊', enabled: true, builtin: true, kind, groups: [], people: [], prompt: promptFor(kind), modelId, tools: toolsFor(kind), skills: [], commands: commandsFor(kind), trigger: defaultMessageTrigger() }
    }
    this.entries = [fallback('group'), fallback('private'), ...groups.filter(group => group.id !== 'group' && group.id !== 'private').map(group => ({
      id: group.id, name: group.name, enabled: true, builtin: false, kind: 'custom' as const, groups: group.groups, people: group.people,
      prompt: promptFor(group.id), modelId, tools: toolsFor(group.id), skills: [], commands: commandsFor(group.id), trigger: defaultMessageTrigger(),
    }))]
    await this.save()
    if (groups.length) await rm(file, { force: true })
  }

  async save(value?: unknown, aiConfig?: AIConfig, mcpConfig?: MCPConfig, deepSeekConfigured = false, skillIds: string[] = []) {
    if (value !== undefined) {
      const entries = schema.extend({ version: z.literal(1) }).parse(value).entries
      const ids = new Set<string>()
      const names = new Set<string>()
      for (const entry of entries) {
        if (ids.has(entry.id) || names.has(entry.name)) throw new Error('BOT 配置名称和标识必须唯一。')
        ids.add(entry.id); names.add(entry.name)
        if (entry.builtin !== ['group', 'private'].includes(entry.id) || (entry.builtin && entry.kind !== (entry.id === 'group' ? 'group' : 'private'))) throw new Error('内置 BOT 配置不可删除。')
        if (entry.enabled && !entry.modelId) throw new Error('启用 BOT 配置请先选择模型。')
        if (entry.enabled && entry.modelId && aiConfig && !aiConfig.get(entry.modelId)) throw new Error('所选模型不存在。')
        if (entry.builtin && (entry.groups.length || entry.people.length)) throw new Error('兜底配置不能直接分配会话。')
        if (entry.enabled && entry.tools.some(tool => tool.startsWith('mcp:deepseek/')) && mcpConfig && !deepSeekConfigured && !(await mcpConfig.deepSeekSettings())?.apiKey) throw new Error('请先设置 DeepSeek API Key。')
        if (entry.skills.some(skill => !skillIds.includes(skill))) throw new Error('BOT 配置引用了不存在的 Skill。')
      }
      for (const id of ['group', 'private']) if (!ids.has(id)) throw new Error('内置兜底 BOT 配置不可删除。')
      const groups = new Set<string>()
      const people = new Set<string>()
      for (const entry of entries.filter(item => !item.builtin)) {
        for (const target of entry.groups) { if (groups.has(target)) throw new Error('同一个群聊只能分配给一个 BOT 配置。'); groups.add(target) }
        for (const target of entry.people) { if (people.has(target)) throw new Error('同一个私聊只能分配给一个 BOT 配置。'); people.add(target) }
      }
      this.entries = entries
    }
    await writeConfig(this.file, JSON.stringify({ version: 1, entries: this.entries }, null, 2))
  }

  async create(input: Omit<BotEntry, 'id' | 'builtin'>, aiConfig: AIConfig, mcpConfig: MCPConfig) {
    this.entries.push({ ...input, id: randomUUID(), builtin: false })
    try { await this.save(undefined, aiConfig, mcpConfig) } catch (error) { this.entries.pop(); throw error }
  }

  resolve(kind: 'group' | 'private', target: string) {
    const assigned = this.entries.find(entry => !entry.builtin && (kind === 'group' ? entry.groups : entry.people).includes(target))
    if (assigned) return assigned.enabled ? assigned : undefined
    return this.entries.find(entry => entry.enabled && entry.id === kind)
  }

  groups(kind: 'group' | 'private', target: string) {
    const entry = this.resolve(kind, target)
    return entry ? [entry.id] : []
  }

  commandEnabled(command: 'new' | 'compact' | 'stop', entry: BotEntry | undefined) { return !!entry?.commands.includes(command) }
}
