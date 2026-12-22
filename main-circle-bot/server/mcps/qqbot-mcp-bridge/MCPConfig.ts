import { memoryTools } from '../memory/tools.js'
import { taskTools } from '../tasks/tools.js'
import { dshTools } from '../../../shared/dshTools.js'
import { providerDirectory } from '../../config/paths.js'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { writeConfig } from '../../custom-agent/writeConfig.js'
import { workspaceTools } from '../../../shared/workspaceTools.js'
import { deepSeekTools } from '../ds-api-mcp/tools.js'
import { imageTools, parseImageSettings } from '../image/tools.js'
import { defaultImageSettings, type ImageDraft } from '../../../shared/imageGeneration.js'

interface Providers {
  deepSeek?: { baseUrl: string; apiKey: string; useFetchApi?: boolean }
  image?: ImageDraft
}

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
  return { id: 'qq', name: 'QQ 消息收发', transport: 'builtin', enabled: true, tools: null }
}

function deepSeek(): MCPEntry {
  return { id: 'deepseek', name: 'DeepSeek 接口工具', transport: 'builtin', enabled: true, tools: deepSeekTools.map(tool => tool.name) }
}

function dsh(): MCPEntry {
  return { id: 'dsh', name: 'DSH 任务', transport: 'builtin', enabled: true, tools: null, catalog: [...dshTools] }
}

function workspace(): MCPEntry {
  return { id: 'workspace', name: '工作区', transport: 'builtin', enabled: true, tools: workspaceTools.map(tool => tool.name), catalog: workspaceTools.map(({ name, description }) => ({ name, description })) }
}

function builtins(): MCPEntry[] {
  return [
    builtin(), deepSeek(), dsh(),
    { id: 'image', name: '图片生成', transport: 'builtin', enabled: true, tools: null, catalog: imageTools.map(({ name, description }) => ({ name, description })) },
    workspace(),
    { id: 'memory', name: '会话记忆', transport: 'builtin', enabled: true, tools: null, catalog: memoryTools.map(({ name, description }) => ({ name, description })) },
    { id: 'tasks', name: '定时任务', transport: 'builtin', enabled: true, tools: null, catalog: taskTools.map(({ name, description }) => ({ name, description })) },
  ]
}

export class MCPConfig {
  readonly file: string
  entries: MCPEntry[] = builtins()
  private providers: Providers = {}

  constructor(directory?: string) {
    this.file = resolve(directory ? resolve(directory, 'config') : providerDirectory, 'mcp.json')
  }

  async load() {
    let saved
    try { saved = JSON.parse(await readFile(this.file, 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }
    this.entries = this.parse(saved).entries
    this.providers = { deepSeek: saved.deepSeek, image: saved.image }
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

  private async write(entries: MCPEntry[], providers = this.providers) {
    await writeConfig(this.file, JSON.stringify({ version: 6, entries, ...providers }, null, 2))
    this.entries = entries
    this.providers = providers
  }

  async saveDeepSeek(value: { baseUrl: string; apiKey?: string; clear?: boolean; useFetchApi?: boolean }) {
    const url = new URL(value.baseUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写有效的 Base URL。')
    const baseUrl = url.href.replace(/\/$/, '')
    const current = this.providers.deepSeek
    const apiKey = value.clear === true ? '' : value.apiKey?.trim() || (current?.baseUrl === baseUrl ? current.apiKey : '')
    if (!apiKey && value.clear !== true) throw new Error('请填写 DeepSeek API Key。')
    const deepSeek = { baseUrl, apiKey, useFetchApi: value.useFetchApi === true }
    await this.write(this.entries, { ...this.providers, deepSeek })
  }

  deepSeekSettings() {
    return this.providers.deepSeek
  }

  publicDeepSeekSettings() {
    const settings = this.providers.deepSeek
    return { baseUrl: settings?.baseUrl ?? 'https://api.deepseek.com', hasApiKey: !!settings?.apiKey, useFetchApi: !!settings?.useFetchApi }
  }

  imageSettings() {
    return this.providers.image
  }

  publicImageSettings() {
    if (!this.providers.image) return defaultImageSettings
    const { baseUrl, model, size, quality, apiKey } = this.providers.image
    return { baseUrl, model, size, quality, hasApiKey: !!apiKey }
  }

  async saveImage(value: unknown) {
    const image = this.providers.image && z.strictObject({ clear: z.literal(true) }).safeParse(value).success
      ? { ...this.providers.image, apiKey: '' }
      : parseImageSettings(value, this.providers.image)
    await this.write(this.entries, { ...this.providers, image })
  }
}
