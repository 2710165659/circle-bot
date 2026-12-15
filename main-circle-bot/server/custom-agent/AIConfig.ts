import { z } from 'zod'
import { defaultOptions, defaultMaxTokens, defaultContextWindow, reasoningLevels, type Reasoning, type ReasoningEfforts, type ModelOptions } from '../../shared/modelProfile.js'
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
  modelName?: string
  reasoningEfforts?: ReasoningEfforts
  name: string
  apiKey: string
  maxTokens: number
  maxContext: number
  reasoning: Reasoning
  options?: ModelOptions
  timeoutSeconds: number
  multimodal?: boolean
}

const effortsSchema = z.partialRecord(z.enum(reasoningLevels), z.string().trim().min(1).max(128).nullable())
const retryCodes = z.array(z.string().trim().min(1).max(128)).min(1).refine(codes => new Set(codes).size === codes.length)
const duration = z.number().int().positive().max(2147483647)
const backoff = z.object({ initialDelayMs: duration, maxDelayMs: duration, jitterRatio: z.number().min(0).max(1) })
  .refine(value => value.initialDelayMs <= value.maxDelayMs)
const optionsSchema = z.object({
  streamIdleTimeoutMs: duration,
  cacheRetention: z.enum(['none', 'short', 'long']),
  maxTokensField: z.enum(['max_tokens', 'max_completion_tokens']).optional(),
  retryPolicy: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('normal'), maxRetries: z.number().int().nonnegative(), retryableCodes: retryCodes.optional(), backoff }),
    z.object({ mode: z.literal('always'), backoff }),
  ]),
})

function nativeProfile(entry: AISettings) {
  const { maxTokensField, ...options } = entry.options ?? defaultOptions()
  const api = aiProvider(entry.protocol).api
  return {
    ...options,
    api, baseURL: entry.baseUrl, displayName: entry.name || entry.model,
    apiKeyEnv: 'CIRCLE_MODEL_' + entry.id.replaceAll('-', '_'),
    timeoutMs: entry.timeoutSeconds * 1000,
    reasoning: entry.reasoning,
    models: [{
      id: entry.model, name: entry.modelName || entry.model, contextWindow: entry.maxContext, maxTokens: entry.maxTokens,
      input: entry.multimodal ? ['text', 'image'] : ['text'], reasoningEfforts: entry.reasoningEfforts ?? false,
      compat: api === 'openai-completions' && maxTokensField ? { maxTokensField } : undefined,
    }],
  }
}

export class AIConfig {
  entries: AISettings[] = []
  readonly file = resolve(dataDirectory, 'config', 'ai.json')

  async load() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      if (!Array.isArray(saved)) throw new Error('模型配置格式错误。')
      const migrate = saved.some(value => !value.profile)
      this.entries = saved.map(value => this.parse(value.profile ? value : { ...value, maxTokens: defaultMaxTokens, maxContext: defaultContextWindow, timeoutSeconds: 300, reasoning: 'off', options: defaultOptions() }))
      if (migrate) await this.save(this.entries)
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
    const modelName = typeof input.modelName === 'string' ? input.modelName.trim() : ''
    if (name.length > 100 || modelName.length > 100) throw new Error('名称不能超过 100 个字符。')
    if (model.length > 256 || (requireModel && !model) || input.apiKey.length > 8192) throw new Error('请填写有效的模型。')
    const maxTokens = input.maxTokens ?? defaultMaxTokens
    const timeoutSeconds = input.timeoutSeconds ?? 300
    const reasoning = input.reasoning ?? 'off'
    const multimodal = input.multimodal ?? false
    if (typeof multimodal !== 'boolean') throw new Error('多模态配置无效。')
    if (typeof maxTokens !== 'number' || !Number.isSafeInteger(maxTokens) || maxTokens < 1) throw new Error('最大输出 tokens 需要是正整数。')
    const maxContext = input.maxContext ?? defaultContextWindow
    if (typeof maxContext !== 'number' || !Number.isSafeInteger(maxContext) || maxContext < 1) throw new Error('最大上下文 tokens 需要是正整数。')
    if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 2147483) throw new Error('超时需要是 1 到 2147483 秒的整数。')
    if (!reasoningLevels.includes(reasoning as Reasoning) || (provider.api === 'google-generative-ai' && reasoning === 'max')) throw new Error('请选择有效的思考强度。')
    const declared = input.reasoningEfforts ?? (reasoning === 'off' ? undefined : { [String(reasoning)]: reasoning })
    let reasoningEfforts: ReasoningEfforts | undefined
    if (declared !== undefined) {
      const result = effortsSchema.safeParse(declared)
      if (!result.success || !Object.hasOwn(result.data, String(reasoning))) throw new Error('默认思考强度必须在推理档位中。')
      const levels = Object.entries(result.data)
      if (!levels.some(([level]) => level !== 'off') || levels.some(([level, value]) => level !== 'off' && !value)) throw new Error('请设置推理档位及对应的 API 参数值。')
      if (provider.api === 'google-generative-ai' && levels.some(([level, value]) => level === 'max' || level === 'off' || level !== value)) throw new Error('Gemini 仅支持 minimal 到 xhigh，参数值应与档位相同。')
      reasoningEfforts = result.data
    }
    const options = optionsSchema.safeParse(input.options ?? defaultOptions())
    if (!options.success) throw new Error('请检查请求参数。重试错误码应唯一，初始延迟应小于或等于最大延迟。')
    const baseUrl = url.href.replace(/\/$/, '')
    const saved = this.entries.find(entry => entry.id === id)
    const apiKey = input.apiKey.trim() || (saved?.protocol === provider.id && saved.baseUrl === baseUrl ? saved.apiKey : '')
    if (!apiKey) throw new Error('请填写 API Key。')
    return { id, modelName, reasoningEfforts, options: options.data, protocol: provider.id, baseUrl, model, name, apiKey, maxTokens, maxContext, timeoutSeconds, reasoning: reasoning as AISettings['reasoning'], multimodal }
  }

  parseInput(value: unknown, requireModel = true) { return this.parse(value, requireModel) }

  async save(settings: AISettings[]) {
    const directory = resolve(this.file, '..')
    await mkdir(directory, { recursive: true })
    const temporary = resolve(directory, `.ai-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(settings.map(entry => ({ ...entry, profile: nativeProfile(entry) })), null, 2) + '\n', { mode: 0o600, flag: 'wx' })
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

