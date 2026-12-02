import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { writeConfig } from '../custom-agent/writeConfig.js'
import { qqTools, scheduledToolNames } from './tools.js'

const entrySchema = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), name: z.string().trim().min(1).max(100),
  transport: z.enum(['builtin', 'stream_http', 'sse']), enabled: z.boolean(),
  url: z.string().optional(), headers: z.record(z.string(), z.string()).optional(),
  tools: z.array(z.string()).nullable(), streaming: z.boolean().optional(),
  catalog: z.array(z.object({ name: z.string(), description: z.string().optional() })).optional(),
  hasHeaders: z.boolean().optional(),
}).transform(({ hasHeaders, streaming, ...entry }) => entry)
const schema = z.object({ entries: z.array(entrySchema) })
export type MCPEntry = z.infer<typeof entrySchema>
export type MCPSettings = z.infer<typeof schema>

export function mcpToolKey(entry: string, tool?: string) {
  return tool === undefined ? `mcp:${entry}` : `mcp:${entry}/${tool}`
}

function connection(entry: MCPEntry) {
  return JSON.stringify([entry.url, entry.transport, entry.headers])
}

function builtin(): MCPEntry {
  return { id: 'qq', name: 'QQ', transport: 'builtin', enabled: true, tools: null }
}

export class MCPConfig {
  readonly file = resolve(process.env.CIRCLE_DATA_DIR ?? './data', 'config', 'mcp.json')
  entries: MCPEntry[] = [builtin()]

  async load() {
    let saved
    try { saved = JSON.parse(await readFile(this.file, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }
    if (saved.version === 5) {
      this.entries = this.parse(saved).entries
      return
    }
    const scoped = saved.version === 3 || saved.version === 4
    const legacy = (value: { entries: Record<string, unknown>[] }) => schema.parse({
      entries: value.entries.map(entry => ({ ...entry, transport: entry.transport === 'http' ? 'stream_http' : entry.transport })),
    }).entries
    const group = legacy(scoped ? saved.group : saved)
    const direct = scoped ? legacy(saved.private) : structuredClone(group)
    const permissions: Record<string, string[]> = {}
    this.entries = [builtin()]
    for (const [kind, entries] of [['group', group], ['private', direct]] as const) {
      for (const entry of entries) {
        if (entry.transport === 'builtin') {
          const selected = entry.tools === null ? qqTools.map(tool => tool.name) : [...entry.tools]
          if (!scoped && saved.version !== 2 && selected.includes('qq_send')) selected.push('qq_send_image', 'qq_send_file')
          if (saved.version !== 4) selected.push(...scheduledToolNames)
          if (entry.enabled) for (const tool of new Set(selected)) (permissions[mcpToolKey('qq', tool)] ??= []).push(kind)
          continue
        }
        const former = this.entries.find(item => item.id === entry.id)
        if (former && (connection(former) !== connection(entry) || JSON.stringify(former.tools) !== JSON.stringify(entry.tools))) {
          entry.id = `legacy-${createHash('sha256').update(JSON.stringify([kind, entry.id])).digest('hex')}`
          entry.name = `${entry.name.slice(0, 93)}（${kind === 'group' ? '群聊' : '私聊'}）`
        }
        if (!this.entries.some(item => item.id === entry.id)) this.entries.push({ ...entry, enabled: true })
        if (entry.enabled) (permissions[mcpToolKey(entry.id)] ??= []).push(kind)
      }
    }
    return permissions
  }

  parse(value: unknown): MCPSettings {
    const settings = schema.parse(value)
    const ids = new Set<string>()
    for (const entry of settings.entries) {
      if (ids.has(entry.id)) throw new Error('MCP 标识重复。')
      ids.add(entry.id)
      if (entry.transport === 'builtin') {
        if (entry.id !== 'qq') throw new Error('需要保留内置 QQ MCP。')
        continue
      }
      if (entry.id === 'qq') throw new Error('需要保留内置 QQ MCP。')
      const url = new URL(entry.url ?? '')
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写 HTTP 或 HTTPS 地址。')
      new Headers(entry.headers)
    }
    if (!ids.has('qq')) throw new Error('需要保留内置 QQ MCP。')
    return { entries: [builtin(), ...settings.entries.filter(entry => entry.id !== 'qq')] }
  }

  publicSettings() {
    return { entries: this.entries.map(({ headers, ...entry }) => ({ ...entry, hasHeaders: !!headers && Object.keys(headers).length > 0 })) }
  }

  async save(value: unknown) {
    const { entries } = this.parse(value)
    for (const entry of entries) {
      const previous = this.entries.find(old => old.id === entry.id)
      if (entry.headers === undefined) entry.headers = previous?.headers
      if (previous && connection(previous) !== connection(entry)) entry.catalog = undefined
    }
    await this.write(entries)
  }

  async write(entries = this.entries) {
    await writeConfig(this.file, JSON.stringify({ version: 5, entries }, null, 2))
    this.entries = entries
  }
}
