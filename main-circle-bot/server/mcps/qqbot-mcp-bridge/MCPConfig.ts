import { dshTools } from '../../../shared/dshTools.js'
import { dataDirectory } from '../../config/paths.js'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { writeConfig } from '../../custom-agent/writeConfig.js'
import { qqTools, scheduledToolNames } from './tools.js'
import { workspaceTools } from '../../../shared/workspaceTools.js'
import { deepSeekTools } from '../ds-api-mcp/tools.js'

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
  return { id: 'qq', name: 'QQ 发送', transport: 'builtin', enabled: true, tools: null }
}

function deepSeek(): MCPEntry {
  return { id: 'deepseek', name: 'DeepSeek', transport: 'builtin', enabled: true, tools: deepSeekTools.map(tool => tool.name) }
}

function dsh(): MCPEntry {
  return { id: 'dsh', name: 'DSH', transport: 'builtin', enabled: true, tools: null, catalog: [...dshTools] }
}

function workspace(): MCPEntry {
  return { id: 'workspace', name: '工作区', transport: 'builtin', enabled: true, tools: workspaceTools.map(tool => tool.name), catalog: workspaceTools.map(({ name, description }) => ({ name, description })) }
}

export class MCPConfig {
  readonly file = resolve(dataDirectory, 'config', 'mcp.json')
  entries: MCPEntry[] = [builtin(), deepSeek(), dsh(), workspace()]

  async load() {
    let saved
    try { saved = JSON.parse(await readFile(this.file, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }
    if (saved.version === 6) {
      this.entries = this.parse(saved).entries
      if (saved.entries.some((entry: MCPEntry) => !entry.enabled)) await this.write(this.entries)
      return
    }
    if (saved.version === 5) {
      const parsed = schema.parse(saved)
      this.entries = this.parse({ entries: [...parsed.entries, deepSeek()] }).entries
      await this.write(this.entries, saved.deepSeek)
      return
    }
    const scoped = saved.version === 3 || saved.version === 4
    const legacy = (value: { entries: Record<string, unknown>[] }) => schema.parse({
      entries: value.entries.map(entry => ({ ...entry, transport: entry.transport === 'http' ? 'stream_http' : entry.transport })),
    }).entries
    const group = saved.version === 6 ? schema.parse(saved.group).entries : legacy(scoped ? saved.group : saved)
    const direct = saved.version === 6 ? schema.parse(saved.private).entries : scoped ? legacy(saved.private) : structuredClone(group)
    const permissions: Record<string, string[]> = {}
    this.entries = [builtin(), deepSeek(), dsh(), workspace()]
    for (const [kind, entries] of [['group', group], ['private', direct]] as const) {
      for (const entry of entries) {
        if (entry.transport === 'builtin') {
          const selected = entry.id === 'deepseek' ? deepSeekTools.map(tool => tool.name) : entry.tools === null ? qqTools.map(tool => tool.name) : [...entry.tools]
          if (!scoped && saved.version !== 2 && selected.includes('qq_send')) selected.push('qq_send_image', 'qq_send_file')
          if (saved.version !== 4) selected.push(...scheduledToolNames)
          if (entry.enabled) for (const tool of new Set(selected)) (permissions[mcpToolKey(entry.id, tool)] ??= []).push(kind)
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
    this.entries.push(deepSeek())
    permissions[mcpToolKey('deepseek')] = []
    for (const tool of deepSeekTools) permissions[mcpToolKey('deepseek', tool.name)] = []
    return permissions
  }

  parse(value: unknown): MCPSettings {
    const settings = schema.parse(value)
    const ids = new Set<string>()
    for (const entry of settings.entries) {
      if (ids.has(entry.id)) throw new Error('MCP 标识重复。')
      ids.add(entry.id)
      if (entry.transport === 'builtin') {
        if (!['qq', 'deepseek', 'dsh', 'workspace'].includes(entry.id)) throw new Error('未知内置 MCP。')
        continue
      }
      if (['qq', 'deepseek', 'dsh', 'workspace'].includes(entry.id)) throw new Error('需要保留内置 MCP。')
      const url = new URL(entry.url ?? '')
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写 HTTP 或 HTTPS 地址。')
      new Headers(entry.headers)
    }
    for (const entry of settings.entries) if (entry.transport === 'builtin' && !['qq', 'deepseek', 'dsh', 'workspace'].includes(entry.id)) throw new Error('未知内置 MCP。')
    for (const id of ['qq', 'deepseek']) if (!ids.has(id)) throw new Error(`需要保留内置 ${id === 'qq' ? 'QQ' : 'DeepSeek'} MCP。`)
    const qq = settings.entries.find(entry => entry.id === 'qq')!
    const ds = settings.entries.find(entry => entry.id === 'deepseek')!
    return { entries: [{ ...builtin(), enabled: true }, { ...deepSeek(), enabled: true }, dsh(), workspace(), ...settings.entries.filter(entry => !['qq', 'deepseek', 'dsh', 'workspace'].includes(entry.id)).map(entry => ({ ...entry, enabled: true }))] }
  }

  publicSettings() {
    return { entries: this.entries.map(({ headers, ...entry }) => ({ ...entry, hasHeaders: !!headers && Object.keys(headers).length > 0 })) }
  }

  async save(value: unknown) {
    const { entries } = this.parse(value)
    for (const entry of entries) {
      if (entry.transport === 'builtin') continue
      const previous = this.entries.find(old => old.id === entry.id)
      if (entry.headers === undefined) entry.headers = previous?.headers
      if (previous && connection(previous) !== connection(entry)) entry.catalog = undefined
    }
    const saved = JSON.parse(await readFile(this.file, 'utf8').catch(() => '{}'))
    await this.write(entries, saved.deepSeek)
  }

  async write(entries = this.entries, deepSeekSettings?: { baseUrl: string; apiKey: string }) {
    let existing = deepSeekSettings
    if (existing === undefined) {
      try { existing = JSON.parse(await readFile(this.file, 'utf8')).deepSeek } catch {}
    }
    await writeConfig(this.file, JSON.stringify({ version: 6, entries, ...(existing ? { deepSeek: existing } : {}) }, null, 2))
    this.entries = entries
  }

  async saveDeepSeek(value: { baseUrl: string; apiKey?: string }) {
    const baseUrl = new URL(value.baseUrl).toString().replace(/\/$/, '')
    if (!/^https?:/.test(baseUrl) || !value.baseUrl.trim()) throw new Error('请填写有效的 Base URL。')
    const current = await this.deepSeekSettings()
    const apiKey = value.apiKey?.trim() || current?.apiKey
    if (!apiKey) throw new Error('请填写 DeepSeek API Key。')
    await this.write(this.entries, { baseUrl, apiKey })
  }

  async deepSeekSettings() {
    try { return JSON.parse(await readFile(this.file, 'utf8')).deepSeek as { baseUrl: string; apiKey: string } | undefined } catch { return undefined }
  }

  async publicDeepSeekSettings() {
    const settings = await this.deepSeekSettings()
    return { baseUrl: settings?.baseUrl ?? 'https://api.deepseek.com', hasApiKey: !!settings?.apiKey }
  }
}
