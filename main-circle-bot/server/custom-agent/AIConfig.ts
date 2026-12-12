import { dataDirectory } from '../config/paths.js'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { aiProvider } from '../../shared/AIProviders.js'
import type { AIProtocol } from '../../shared/AIProviders.js'

export interface AISettings {
  id: string
  protocol: AIProtocol
  baseUrl: string
  model: string
  name: string
  apiKey: string
  maxTokens: number
  maxContext: number
  temperature?: number
  topP?: number
  reasoning: 'off' | 'low' | 'medium' | 'high'
  timeoutSeconds: number
  parameters: Record<string, unknown>
  multimodal?: boolean
}

export class AIConfig {
  entries: AISettings[] = []
  readonly file = resolve(dataDirectory, 'config', 'ai.json')

  async load() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      if (!Array.isArray(saved)) throw new Error('模型配置格式错误。')
      this.entries = saved.map(value => this.parse(value))
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }

  publicSettings() { return this.entries.map(({ apiKey, ...settings }) => ({ ...settings, hasApiKey: !!apiKey })) }
  get(id: string) { return this.entries.find(entry => entry.id === id) }

  parse(value: unknown, requireModel = true): AISettings {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('AI 配置格式错误。')
    const input = value as Record<string, unknown>
    const id = typeof input.id === 'string' && /^[\w-]{1,80}$/.test(input.id) ? input.id : randomUUID()
    const provider = aiProvider(String(input.protocol))
    if (typeof input.baseUrl !== 'string' || typeof input.model !== 'string' || typeof input.apiKey !== 'string') throw new Error('请完整填写 AI 接入配置。')
    let url: URL
    try { url = new URL(input.baseUrl) } catch { throw new Error('请填写有效的 API 地址。') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('API 地址需要使用 HTTP 或 HTTPS，且不包含认证信息、查询参数。')
    const model = input.model.trim()
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name.length > 100) throw new Error('名称不能超过 100 个字符。')
    if (model.length > 256 || (requireModel && !model) || input.apiKey.length > 8192) throw new Error('请填写有效的模型。')
    const maxTokens = input.maxTokens ?? 10_000
    const timeoutSeconds = input.timeoutSeconds ?? 60
    const temperature = input.temperature
    const topP = input.topP
    const reasoning = input.reasoning ?? 'off'
    const multimodal = input.multimodal ?? false
    if (typeof multimodal !== 'boolean') throw new Error('多模态配置无效。')
    if (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1_000_000) throw new Error('最大输出 tokens 需要是 1 到 1000000 的整数。')
    const maxContext = input.maxContext ?? (/gpt/i.test(model) ? 256_000 : 1_000_000)
    if (typeof maxContext !== 'number' || !Number.isInteger(maxContext) || maxContext < 1 || maxContext > 1_000_000) throw new Error('最大上下文 tokens 需要是 1 到 1000000 的整数。')
    if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 600) throw new Error('超时需要是 1 到 600 秒的整数。')
    if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)) throw new Error('Temperature 需要在 0 到 2 之间。')
    if (topP !== undefined && (typeof topP !== 'number' || !Number.isFinite(topP) || topP < 0 || topP > 1)) throw new Error('Top P 需要在 0 到 1 之间。')
    if (!['off', 'low', 'medium', 'high'].includes(String(reasoning))) throw new Error('请选择有效的思考强度。')
    const parameters = input.parameters ?? {}
    if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters) || JSON.stringify(parameters).length > 16_384) throw new Error('自定义参数需要是 JSON 对象。')
    const reserved = new Set(['messages', 'input', 'contents', 'system', 'systemInstruction', 'system_instruction', 'instructions', 'tools', 'tool_choice', 'toolChoice', 'toolConfig', 'model', 'stream', 'stream_options', 'previous_response_id', 'conversation', 'cachedContent', 'cached_content', 'context_management', '__proto__', 'constructor', 'prototype', 'generationConfig', 'generation_config', 'config', 'httpOptions', 'abortSignal', 'maxOutputTokens', 'topP', 'thinkingConfig', 'max_tokens', 'max_completion_tokens', 'max_output_tokens', 'temperature', 'top_p', 'thinking', 'reasoning', 'reasoning_effort'])
    if (Object.keys(parameters).some(key => reserved.has(key))) throw new Error('自定义参数包含受管理字段，请使用上方对应设置。')
    const baseUrl = url.href.replace(/\/$/, '')
    const saved = this.entries.find(entry => entry.id === id)
    const apiKey = input.apiKey.trim() || (saved?.protocol === provider.id && saved.baseUrl === baseUrl ? saved.apiKey : '')
    if (!apiKey) throw new Error('请填写 API Key。')
    return { id, protocol: provider.id, baseUrl, model, name, apiKey, maxTokens, maxContext, temperature, topP, timeoutSeconds, reasoning: reasoning as AISettings['reasoning'], parameters: parameters as Record<string, unknown>, multimodal }
  }

  parseInput(value: unknown, requireModel = true) { return this.parse(value, requireModel) }

  async save(settings: AISettings[]) {
    const directory = resolve(this.file, '..')
    await mkdir(directory, { recursive: true })
    const temporary = resolve(directory, `.ai-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.file)
      this.entries = settings
    } finally { await rm(temporary, { force: true }) }
  }

  async saveOne(value: unknown) {
    const id = value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? (value as { id: string }).id : randomUUID()
    const parsed = this.parse({ ...(value as object), id })
    if (this.entries.some(entry => entry.id === parsed.id) && !(value as { id?: unknown }).id) throw new Error('模型标识重复。')
    await this.save(this.entries.some(entry => entry.id === parsed.id) ? this.entries.map(entry => entry.id === parsed.id ? parsed : entry) : [...this.entries, parsed])
    return parsed
  }

  async remove(id: string) { await this.save(this.entries.filter(entry => entry.id !== id)) }
}

