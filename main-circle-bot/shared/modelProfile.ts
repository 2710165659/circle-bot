export const reasoningLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export const defaultMaxTokens = 128_000
export const defaultContextWindow = 1_000_000
export type Reasoning = typeof reasoningLevels[number]
export type ReasoningEfforts = Partial<Record<Reasoning, string | null>>
export const defaultRetryCodes = ['EMPTY_RESPONSE', 'INVALID_TOOL_ARGUMENTS', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT']

export interface ModelOptions {
  streamIdleTimeoutMs: number
  cacheRetention: 'none' | 'short' | 'long'
  maxTokensField?: 'max_tokens' | 'max_completion_tokens'
  retryPolicy: {
    mode: 'normal' | 'always'
    maxRetries?: number
    retryableCodes?: string[]
    backoff: { initialDelayMs: number; maxDelayMs: number; jitterRatio: number }
  }
}

export function defaultOptions(): ModelOptions {
  return {
    streamIdleTimeoutMs: 300_000, cacheRetention: 'short',
    retryPolicy: { mode: 'normal', maxRetries: 5, retryableCodes: [...defaultRetryCodes], backoff: { initialDelayMs: 500, maxDelayMs: 10_000, jitterRatio: 0.1 } },
  }
}
