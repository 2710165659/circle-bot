import timers from 'node:timers/promises'

const timeoutMs = 180_000
const retryable = new Set([502, 503, 504])
const maxAttempts = 3

async function readBody(response: Response, limit: number) {
  if (!response.body) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > limit) throw new Error('服务返回的数据过大。')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks, size)
}

function safeMessage(value: unknown, apiKey: string) {
  if (typeof value !== 'string' || !value || /[<>]/.test(value)) return ''
  return value.replaceAll(apiKey, '[已隐藏]')
    .replace(/https?:\/\/\S+|data:\S+|\bsk-[\w-]+/gi, '[已隐藏]')
    .replace(/(?:authorization|bearer|api[-_ ]?key|token|signature|secret|cookie)\b.*/is, '[已隐藏]')
    .replace(/\s+/g, ' ').trim().slice(0, 240)
}

async function errorDetail(response: Response, apiKey: string) {
  const body = await readBody(response, 8192).catch(() => undefined)
  const text = body?.toString('utf8').trim() ?? ''
  let requestId = response.headers.get('x-request-id') ?? response.headers.get('request-id')
  let message: unknown = text
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const result = JSON.parse(text)
      requestId ??= result.request_id ?? result.error?.request_id
      message = result.error?.message ?? result.message ?? result.error?.code ?? result.error
    } catch { message = undefined }
  }
  const firstId = typeof requestId === 'string' ? requestId.split(',', 1)[0].trim() : ''
  const id = /^[\w.:-]{1,128}$/.test(firstId) ? safeMessage(firstId, apiKey) : ''
  return [safeMessage(message, apiKey), id && `request_id=${id}`].filter(Boolean).join('，')
}

function retryDelay(response: Response, attempt: number, detail: string) {
  const value = response.headers.get('retry-after')
  const unavailable = response.status === 503 && /no available compatible accounts/i.test(detail)
  const backoff = (unavailable ? 10_000 : 1000) * 2 ** (attempt - 1)
  if (!value) return backoff
  const wait = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isNaN(wait) ? backoff : Math.max(backoff, wait)
}

export function createImageRequest(apiKey: string, signal: AbortSignal) {
  const deadline = Date.now() + timeoutMs
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  return async (url: string | URL, limit: number, init: RequestInit = {}) => {
    const stage = init.method === 'POST' ? '图片生成' : '图片下载'
    const statuses: number[] = []
    for (let attempt = 1; ; attempt++) {
      const failure = `${stage}失败（第 ${attempt} 次请求）`
      let detail: string
      try {
        timeout.throwIfAborted()
        const response = await fetch(url, { ...init, redirect: 'error', signal: timeout })
        if (response.ok) return await readBody(response, limit)
        statuses.push(response.status)
        detail = await errorDetail(response, apiKey)
        timeout.throwIfAborted()
        const wait = retryDelay(response, attempt, detail)
        if (retryable.has(response.status) && attempt < maxAttempts && Date.now() + wait < deadline) {
          await timers.setTimeout(wait, undefined, { signal: timeout })
          continue
        }
      } catch (error) {
        signal.throwIfAborted()
        let reason = error instanceof Error ? safeMessage(error.message, apiKey) : ''
        if (timeout.aborted) reason = '生图和下载总耗时超过 180 秒'
        throw new Error(`${failure}，${reason || '请求失败'}`)
      }
      throw new Error(`${failure}，HTTP ${statuses.join(' → HTTP ')}${detail ? `，${detail}` : ''}`)
    }
  }
}
