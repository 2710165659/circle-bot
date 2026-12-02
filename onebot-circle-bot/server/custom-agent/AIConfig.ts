import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { aiProvider } from '../../shared/AIProviders.js'
import type { AIProtocol } from '../../shared/AIProviders.js'

export interface AISettings {
  protocol: AIProtocol
  baseUrl: string
  model: string
  apiKey: string
  maxTokens: number
  temperature?: number
  topP?: number
  reasoning: 'off' | 'low' | 'medium' | 'high'
  timeoutSeconds: number
  parameters: Record<string, unknown>
  multimodal?: boolean
  completionMode?: 'stream' | 'complete' | 'replay'
}

export class AIConfig {
  settings: AISettings | undefined
  readonly file = resolve(process.env.CIRCLE_DATA_DIR ?? './data', 'config', 'ai.json')

  async load() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      if (saved?.model) this.settings = this.parse(saved)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  publicSettings() {
    if (!this.settings) return null
    const { apiKey, ...settings } = this.settings
    return { ...settings, hasApiKey: !!apiKey }
  }

  parse(value: unknown, requireModel = true): AISettings {
    if (!value || typeof value !== 'object') throw new Error('AI 配置格式错误。')
    const input = value as Record<string, unknown>
    const provider = aiProvider(String(input.protocol))
    if (typeof input.baseUrl !== 'string' || typeof input.model !== 'string' || typeof input.apiKey !== 'string') throw new Error('请完整填写 AI 接入配置。')
    let url: URL
    try { url = new URL(input.baseUrl) } catch { throw new Error('请填写有效的 API 地址。') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('API 地址需要使用 HTTP 或 HTTPS，且不包含认证信息、查询参数。')
    const model = input.model.trim()
    if (model.length > 256 || (requireModel && !model) || input.apiKey.length > 8192) throw new Error('请填写有效的模型。')
    const maxTokens = input.maxTokens ?? 2048
    const timeoutSeconds = input.timeoutSeconds ?? 60
    const temperature = input.temperature
    const topP = input.topP
    const reasoning = input.reasoning ?? 'off'
    const completionMode = input.completionMode ?? 'stream'
    const multimodal = input.multimodal ?? false
    if (typeof multimodal !== 'boolean') throw new Error('多模态配置无效。')
    if (!['stream', 'complete', 'replay'].includes(String(completionMode))) throw new Error('模型响应模式无效。')
    if (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1_000_000) throw new Error('最大输出 tokens 需要是 1 到 1000000 的整数。')
    if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 600) throw new Error('超时需要是 1 到 600 秒的整数。')
    if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)) throw new Error('Temperature 需要在 0 到 2 之间。')
    if (topP !== undefined && (typeof topP !== 'number' || !Number.isFinite(topP) || topP < 0 || topP > 1)) throw new Error('Top P 需要在 0 到 1 之间。')
    if (!['off', 'low', 'medium', 'high'].includes(String(reasoning))) throw new Error('请选择有效的思考强度。')
    const parameters = input.parameters ?? {}
    if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters) || JSON.stringify(parameters).length > 16_384) throw new Error('自定义参数需要是 JSON 对象。')
    const reserved = new Set([
      'messages', 'input', 'contents', 'system', 'systemInstruction', 'system_instruction', 'instructions',
      'tools', 'tool_choice', 'toolChoice', 'toolConfig', 'model', 'stream', 'stream_options',
      'previous_response_id', 'conversation', 'cachedContent', 'cached_content', 'context_management',
      '__proto__', 'constructor', 'prototype', 'generationConfig', 'generation_config', 'config',
      'httpOptions', 'abortSignal', 'maxOutputTokens', 'topP', 'thinkingConfig', 'max_tokens',
      'max_completion_tokens', 'max_output_tokens', 'temperature', 'top_p', 'thinking', 'reasoning', 'reasoning_effort',
    ])
    if (Object.keys(parameters).some(key => reserved.has(key))) throw new Error('自定义参数包含受管理字段，请使用上方对应设置。')
    const baseUrl = url.href.replace(/\/$/, '')
    const savedKey = this.settings?.protocol === provider.id && this.settings.baseUrl === baseUrl ? this.settings.apiKey : ''
    return {
      protocol: provider.id, baseUrl, model,
      apiKey: input.apiKey.trim() || savedKey,
      maxTokens, temperature, topP, timeoutSeconds, reasoning: reasoning as AISettings['reasoning'], parameters: parameters as Record<string, unknown>,
      completionMode: completionMode as AISettings['completionMode'], multimodal,
    }
  }

  async save(settings: AISettings | undefined) {
    const directory = resolve(this.file, '..')
    await mkdir(directory, { recursive: true })
    const temporary = resolve(directory, `.ai-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(settings ?? null, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.file)
      this.settings = settings
    } finally {
      await rm(temporary, { force: true })
    }
  }
}
