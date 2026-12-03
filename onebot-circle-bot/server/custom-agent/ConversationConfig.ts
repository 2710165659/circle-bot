import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { writeConfig } from './writeConfig.js'
import { fallbackNames, isFallback } from '../../shared/ConversationContact.js'
import { defaultPrompts } from '../../shared/defaultPrompts.js'
import { mcpToolKey } from '../qqbot-mcp-bridge/MCPConfig.js'
import { historyImageToolName } from '../qqbot-mcp-bridge/tools.js'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const members = z.array(z.string().trim().min(1).max(200))
const userGroup = z.strictObject({ id, name: z.string().trim().min(1).max(100), groups: members, people: members })
const prompt = z.string().max(32000)
const access = z.record(z.string(), z.array(id))
const commands = z.strictObject({ new: z.array(id), compact: z.array(id) })
const savedCommands = z.union([commands, z.strictObject({ new: z.array(id), compile: z.array(id) }).transform(value => ({ new: value.new, compact: value.compile }))])
const schema = z.strictObject({ groups: z.array(userGroup), prompts: z.record(id, prompt.nullable()), commands, tools: access })
const patchSchema = schema.partial().extend({ expectedGroups: z.array(userGroup).optional() })
const assignment = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('command'), key: z.enum(['new', 'compact']), groupId: id, checked: z.boolean() }),
  z.strictObject({ kind: z.literal('tool'), key: z.string().regex(/^(mcp|skill):.{1,2048}$/), groupId: id, checked: z.boolean() }),
])
const legacySettings = z.object({ prompt, commands: z.object({ new: z.boolean(), compact: z.boolean() }) })
const legacySchema = z.object({ group: legacySettings, private: legacySettings })
export type Command = keyof z.infer<typeof commands>

const formerIdentity = '你是 Circle Bot，可使用已授权的 QQ 工具回复。'
const formerPrompts = {
  group: [
    `${formerIdentity}按需回复，未提及你时可以保持安静。`,
    '你是 Circle Bot，可使用 QQ 工具回复。群聊中只有有人明确提及你或明显在与你对话时，才针对该人或相关事件回复，未被提及且无明显对话指向时保持安静、不主动发消息。',
    '你是 Circle Bot，当前处于QQ群聊环境中，应使用 QQ 相关工具回复。',
  ],
  private: [formerIdentity, '你是 Circle Bot，可使用 QQ 工具回复。'],
}
const defaultIds = ['group', 'private'] as const
const historyImageKey = mcpToolKey('qq', historyImageToolName)

function normalizeGroups(groups: z.infer<typeof userGroup>[], strict: boolean) {
  const assignedGroups = new Set<string>()
  const assignedPeople = new Set<string>()
  function claim(values: string[], assigned: Set<string>) {
    return [...new Set(values)].filter(value => {
      if (assigned.has(value)) {
        if (strict) throw new Error('同一个群聊或私聊只能加入一个用户组。')
        return false
      }
      assigned.add(value)
      return true
    })
  }
  return groups.map(group => isFallback(group.id)
    ? { id: group.id, name: fallbackNames[group.id], groups: [], people: [] }
    : { ...group, groups: claim(group.groups, assignedGroups), people: claim(group.people, assignedPeople) })
}

export class ConversationConfig {
  readonly file = resolve(process.env.CIRCLE_DATA_DIR ?? './data', 'config', 'conversations.json')
  settings: z.infer<typeof schema> = {
    groups: [
      { id: 'group', name: fallbackNames.group, groups: [], people: [] },
      { id: 'private', name: fallbackNames.private, groups: [], people: [] },
    ],
    prompts: { ...defaultPrompts },
    commands: { new: [...defaultIds], compact: [...defaultIds] },
    tools: {},
  }

  async load(defaultTools: Record<string, string[]>) {
    this.settings.tools = defaultTools
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      if (saved.version === 2) {
        const { version, ...settings } = saved
        this.settings = schema.extend({ commands: savedCommands }).parse(settings)
        this.settings.groups = normalizeGroups(this.settings.groups, false)
      } else {
        const legacy = legacySchema.parse(saved)
        this.settings.prompts = { group: legacy.group.prompt, private: legacy.private.prompt }
        this.settings.commands = {
          new: defaultIds.filter(kind => legacy[kind].commands.new),
          compact: defaultIds.filter(kind => legacy[kind].commands.compact),
        }
      }
      for (const kind of defaultIds) {
        const savedPrompt = this.settings.prompts[kind]
        if (savedPrompt === undefined || (savedPrompt !== null && formerPrompts[kind].includes(savedPrompt))) {
          this.settings.prompts[kind] = defaultPrompts[kind]
        }
      }
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    this.settings.tools[historyImageKey] ??= [...(this.settings.tools[mcpToolKey('qq', 'qq_history')] ?? [])]
  }

  async save(value: unknown, availableTools?: () => Promise<string[]>) {
    const { expectedGroups, ...changes } = patchSchema.parse(value)
    if (expectedGroups && JSON.stringify(expectedGroups) !== JSON.stringify(this.settings.groups)) {
      throw new Error('用户组已被更新，请刷新页面后重试。')
    }
    const settings = { ...this.settings, ...changes }
    settings.groups = normalizeGroups(settings.groups, true)
    const ids = new Set<string>()
    const names = new Set<string>()
    for (const group of settings.groups) {
      if (ids.has(group.id) || names.has(group.name)) throw new Error('用户组标识和名称必须唯一。')
      ids.add(group.id)
      names.add(group.name)
    }
    if (!defaultIds.every(id => ids.has(id))) throw new Error('请保留两个默认用户组。')
    const active = (values: string[]) => [...new Set(values.filter(id => ids.has(id)))]
    settings.prompts = Object.fromEntries(Object.entries(settings.prompts).filter(([id]) => ids.has(id)))
    settings.commands = { new: active(settings.commands.new), compact: active(settings.commands.compact) }
    settings.tools = Object.fromEntries(Object.entries(settings.tools).map(([key, groups]) => [key, active(groups)]))
    const priorIds = new Set(this.settings.groups.map(group => group.id))
    const added = settings.groups.filter(group => !priorIds.has(group.id)).map(group => group.id)
    if (added.length) {
      const enabledTools = await availableTools?.() ?? Object.keys(settings.tools)
      for (const key of enabledTools) settings.tools[key] = active([...(settings.tools[key] ?? []), ...added])
      for (const command of ['new', 'compact'] as const) settings.commands[command] = active([...settings.commands[command], ...added])
      for (const groupId of added) {
        if (!Object.hasOwn(settings.prompts, groupId)) settings.prompts[groupId] = settings.prompts.private ?? defaultPrompts.private
      }
    }
    await this.write(settings)
  }

  async write(settings = this.settings) {
    await writeConfig(this.file, JSON.stringify({ version: 2, ...settings }, null, 2))
    this.settings = settings
  }

  async assign(value: unknown) {
    const { kind, key, groupId, checked } = assignment.parse(value)
    if (!this.settings.groups.some(group => group.id === groupId)) throw new Error('该用户组已被删除，请刷新页面。')
    const field = kind === 'command' ? 'commands' : 'tools'
    const current = this.settings[field]
    const selected = new Set((current as Record<string, string[]>)[key])
    if (checked) selected.add(groupId)
    else selected.delete(groupId)
    await this.write({ ...this.settings, [field]: { ...current, [key]: [...selected] } })
  }

  groups(kind: 'group' | 'private', target: string) {
    const group = this.settings.groups.find(group => (kind === 'group' ? group.groups : group.people).includes(target))
    return [group?.id ?? kind]
  }

  prompt(kind: 'group' | 'private', groups: string[]) {
    const own = this.settings.prompts[groups[0]]
    const configured = own === null ? this.settings.prompts.private : own?.trim() || this.settings.prompts[kind]
    return configured?.trim() ?? ''
  }

  commandEnabled(command: Command, groups: string[]) {
    return groups.some(id => this.settings.commands[command].includes(id))
  }

  toolEnabled(key: string, groups: string[]) {
    return groups.some(id => this.settings.tools[key]?.includes(id))
  }
}
