import { memoryTools } from '../mcps/memory/tools.js'
import { taskTools } from '../mcps/tasks/tools.js'
import { dataDirectory, providerDirectory } from '../config/paths.js'
import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { z } from 'zod'
import { writeConfig } from './writeConfig.js'
import type { AIConfig } from './AIConfig.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'
import { mcpToolKey } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { qqTools } from '../mcps/qqbot-mcp-bridge/tools.js'
import { basePrompt } from './runtimePrompt.js'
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
  private readonly modelFile: string

  constructor(directory?: string, providers = directory ? resolve(directory, 'config') : providerDirectory) {
    this.file = resolve(directory ?? dataDirectory, 'config', 'bots.json')
    this.modelFile = resolve(providers, 'bots.json')
  }
  entries: BotEntry[] = []

  async load(aiConfig: AIConfig, skillLibrary?: SkillLibrary) {
    const saved = await readFile(this.file, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (saved !== undefined) {
      this.entries = schema.parse(JSON.parse(saved)).entries
      if (this.entries.some(entry => basePrompt(entry.prompt) !== entry.prompt)) {
        for (const entry of this.entries) entry.prompt = basePrompt(entry.prompt)
        await this.save()
      } else await this.syncModels(this.entries)
      if (skillLibrary) {
        const available = new Set(await skillLibrary.ids())
        this.entries = this.entries.map(entry => ({ ...entry, skills: entry.skills.filter(id => available.has(id)) }))
      }
      return
    }
    const modelId = aiConfig.entries[0]?.id ?? null
    const tools = [
      ...qqTools.map(tool => mcpToolKey('qq', tool.name)),
      ...memoryTools.map(tool => mcpToolKey('memory', tool.name)),
      ...taskTools.map(tool => mcpToolKey('tasks', tool.name)),
    ]
    this.entries = (['group', 'private'] as const).map(kind => ({
      id: kind, kind, name: kind === 'group' ? '兜底群聊' : '兜底私聊', enabled: !!modelId,
      builtin: true, groups: [], people: [], prompt: defaultPrompts[kind], modelId,
      tools: [...tools], skills: [], commands: ['new', 'compact', 'stop'], trigger: defaultMessageTrigger(),
    }))
    await this.save()
  }

  async save(value?: unknown, aiConfig?: AIConfig, skillIds: string[] = []) {
    const entries = value === undefined ? this.entries : schema.parse(value).entries
    if (value !== undefined) {
      const ids = new Set<string>()
      const names = new Set<string>()
      for (const entry of entries) {
        if (ids.has(entry.id) || names.has(entry.name)) throw new Error('会话配置名称和标识必须唯一。')
        ids.add(entry.id); names.add(entry.name)
        if (entry.builtin !== ['group', 'private'].includes(entry.id) || (entry.builtin && entry.kind !== (entry.id === 'group' ? 'group' : 'private'))) throw new Error('内置会话配置不可删除。')
        if (!entry.builtin && entry.kind !== 'custom') throw new Error('自定义配置类型错误。')
        if (entry.enabled && !entry.modelId) throw new Error('启用会话配置请先选择模型。')
        if (entry.enabled && entry.modelId && aiConfig && !aiConfig.get(entry.modelId)) throw new Error('所选模型不存在。')
        if (entry.builtin && (entry.groups.length || entry.people.length)) throw new Error('兜底配置不能直接分配会话。')
        if (entry.skills.some(skill => !skillIds.includes(skill))) throw new Error('会话配置引用了不存在的 Skill。')
      }
      for (const id of ['group', 'private']) if (!ids.has(id)) throw new Error('内置兜底会话配置不可删除。')
      const groups = new Set<string>()
      const people = new Set<string>()
      for (const entry of entries.filter(item => !item.builtin)) {
        for (const target of entry.groups) { if (groups.has(target)) throw new Error('同一个群聊只能分配给一个会话配置。'); groups.add(target) }
        for (const target of entry.people) { if (people.has(target)) throw new Error('同一个私聊只能分配给一个会话配置。'); people.add(target) }
      }
    }
    await this.syncModels(entries)
    try {
      await writeConfig(this.file, JSON.stringify({ version: 1, entries }, null, 2))
    } catch (error) {
      await this.syncModels(this.entries)
      throw error
    }
    this.entries = entries
  }

  private async syncModels(bots: BotEntry[]) {
    if (!relative(this.file, this.modelFile)) return
    const entries = bots.map(({ id, enabled, builtin, modelId, groups, people }) => ({ id, enabled, builtin, modelId, groups, people }))
    await writeConfig(this.modelFile, JSON.stringify({ entries }))
  }

  resolve(kind: 'group' | 'private', target: string) {
    const assigned = this.entries.find(entry => !entry.builtin && (kind === 'group' ? entry.groups : entry.people).includes(target))
    if (assigned) return assigned.enabled ? assigned : undefined
    return this.entries.find(entry => entry.enabled && entry.id === kind)
  }

  commandEnabled(command: 'new' | 'compact' | 'stop', entry: BotEntry | undefined) { return !!entry?.commands.includes(command) }
}
