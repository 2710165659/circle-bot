import { memoryTools } from '../memory/tools.js'
import { taskTools } from '../tasks/tools.js'
import { dshTools } from '../../../shared/dshTools.js'
import { dataDirectory } from '../../config/paths.js'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { writeConfig } from '../../custom-agent/writeConfig.js'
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

function builtins(): MCPEntry[] {
  return [
    builtin(), deepSeek(), dsh(), workspace(),
    { id: 'memory', name: '会话记忆', transport: 'builtin', enabled: true, tools: null, catalog: memoryTools.map(({ name, description }) => ({ name, description })) },
    { id: 'tasks', name: '定时任务', transport: 'builtin', enabled: true, tools: null, catalog: taskTools.map(({ name, description }) => ({ name, description })) },
  ]
}

export class MCPConfig {
  readonly file = resolve(dataDirectory, 'config', 'mcp.json')
  entries: MCPEntry[] = builtins()

  async load() {
    let saved
    try { saved = JSON.parse(await readFile(this.file, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }
    this.entries = this.parse(saved).entries
  }

  parse(value: unknown): MCPSettings {
    const settings = schema.parse(value)
    const reserved = new Set(builtins().map(entry => entry.id))
    const ids = new Set<string>()
    for (const entry of settings.entries) {
      if (ids.has(entry.id)) throw new Error('MCP 标识重复。')
      ids.add(entry.id)
      if (entry.transport === 'builtin') {
        if (!reserved.has(entry.id)) throw new Error('未知内置 MCP。')
        continue
      }
      if (reserved.has(entry.id)) throw new Error('需要保留内置 MCP。')
      const url = new URL(entry.url ?? '')
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写 HTTP 或 HTTPS 地址。')
      new Headers(entry.headers)
    }
    const external = settings.entries.filter(entry => entry.transport !== 'builtin')
    return { entries: [...builtins(), ...external.map(entry => ({ ...entry, enabled: true }))] }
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
    await this.write(entries)
  }

  async write(entries = this.entries, deepSeekSettings?: { baseUrl: string; apiKey: string }) {
    let existing = deepSeekSettings
    if (existing === undefined) {
      try { existing = JSON.parse(await readFile(this.file, 'utf8')).deepSeek } catch {}
    }
    await writeConfig(this.file, JSON.stringify({ version: 6, entries, ...(existing ? { deepSeek: existing } : {}) }, null, 2))
    this.entries = entries
  }

  async saveDeepSeek(value: { baseUrl: string; apiKey?: string; clear?: boolean }) {
    const url = new URL(value.baseUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写有效的 Base URL。')
    const baseUrl = url.href.replace(/\/$/, '')
    if (value.clear === true) return this.write(this.entries, { baseUrl, apiKey: '' })
    const current = await this.deepSeekSettings()
    const apiKey = value.apiKey?.trim() || (current?.baseUrl === baseUrl ? current.apiKey : '')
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
