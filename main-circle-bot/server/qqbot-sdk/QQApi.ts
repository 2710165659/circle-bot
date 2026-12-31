import type { AccessToken } from './model/AccessToken.js'
import type { Credentials } from './model/Credentials.js'

export class QQApiError extends Error {
  constructor(readonly status: number, readonly code?: number | string, readonly operation = 'request') {
    super(`QQ API HTTP ${status}${code === undefined ? '' : ` (code ${code})`}`)
  }
}

export class QQApi {
  #token?: { value: string; expiresAt: number }
  #refresh?: Promise<string>

  constructor(
    private readonly credentials: Credentials,
    private readonly fetchRequest: typeof fetch = fetch,
  ) {}

  async authorization(): Promise<string> {
    if (this.#token && this.#token.expiresAt > Date.now()) return `QQBot ${this.#token.value}`

    this.#refresh ??= this.refreshToken().finally(() => { this.#refresh = undefined })
    return `QQBot ${await this.#refresh}`
  }

  async downloadGroupFile(source: string, signal?: AbortSignal) {
    const url = new URL(source)
    const hosts = new Set(['api.bot.qq.com', 'api.sgroup.qq.com', 'multimedia.nt.qq.com.cn', 'multimedia.nt.qq.com'])
    const qqFileHost = url.hostname === 'ftn.qq.com' || url.hostname.endsWith('.ftn.qq.com')
    if (url.protocol !== 'https:' || url.port || url.username || url.password || (!hosts.has(url.hostname) && !qqFileHost)) return
    signal?.throwIfAborted()
    let authorization = await this.authorization()
    let response = await this.fetchFile(url, authorization, signal)
    if (response.status === 401 && authorization === `QQBot ${this.#token?.value}`) {
      await response.body?.cancel()
      this.#token = undefined
      authorization = await this.authorization()
      response = await this.fetchFile(url, authorization, signal)
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new QQApiError(response.status)
    }
    const maxBytes = 50 * 1024 * 1024
    const declaredSize = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      await response.body.cancel()
      throw new Error('QQ 文件超过 OCR 下载大小限制。')
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      signal?.throwIfAborted()
      size += chunk.byteLength
      if (size > maxBytes) {
        await response.body.cancel()
        throw new Error('QQ 文件超过 OCR 下载大小限制。')
      }
      chunks.push(Buffer.from(chunk))
    }
    return { data: Buffer.concat(chunks, size), contentType: response.headers.get('content-type') ?? '', disposition: response.headers.get('content-disposition') ?? '' }
  }

  private fetchFile(url: URL, authorization: string, signal?: AbortSignal) {
    return this.followFileRedirects(url, authorization, signal)
  }

  private async followFileRedirects(initial: URL, authorization: string, signal?: AbortSignal) {
    const hosts = new Set(['api.bot.qq.com', 'api.sgroup.qq.com', 'multimedia.nt.qq.com.cn', 'multimedia.nt.qq.com', 'ftn.qq.com'])
    let url = initial
    for (let attempt = 0; attempt <= 5; attempt++) {
      const response = await this.fetchRequest(url, {
        headers: { Authorization: authorization, Accept: '*/*' },
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
      })
      if (![301, 302, 303, 307, 308].includes(response.status)) return response
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location || attempt === 5) throw new Error('QQ 文件下载重定向失败。')
      const next = new URL(location, url)
      const qqFileHost = next.hostname === 'ftn.qq.com' || next.hostname.endsWith('.ftn.qq.com')
      if (next.protocol !== 'https:' || next.port || next.username || next.password || (!hosts.has(next.hostname) && !qqFileHost)) throw new Error('QQ 文件下载重定向地址不受支持。')
      url = next
    }
    throw new Error('QQ 文件下载重定向次数超限。')
  }

  async request<T>(path: `/${string}`, body?: object, method?: 'GET' | 'POST' | 'PATCH' | 'DELETE', signal?: AbortSignal): Promise<T> {
    const authorization = await this.authorization()
    try {
      return await this.requestJson<T>(path, body, authorization, method, signal)
    } catch (error) {
      if (error instanceof QQApiError && error.status === 401 && authorization === `QQBot ${this.#token?.value}`) {
        this.#token = undefined
      }
      throw error
    }
  }

  private async refreshToken(): Promise<string> {
    const token = await this.requestJson<AccessToken>('/app/getAppAccessToken', this.credentials)
    const seconds = Number(token.expires_in)
    if (!token.access_token || !Number.isFinite(seconds) || seconds <= 0) {
      throw new Error('QQ API returned an invalid AccessToken')
    }

    this.#token = { value: token.access_token, expiresAt: Date.now() + (seconds - Math.min(60, seconds / 2)) * 1000 }
    return token.access_token
  }

  private async requestJson<T>(path: `/${string}`, body?: object, authorization?: string, method?: string, signal?: AbortSignal): Promise<T> {
    const headers = new Headers({ Accept: 'application/json' })
    if (authorization) headers.set('Authorization', authorization)
    if (body) headers.set('Content-Type', 'application/json')
    const response = await this.fetchRequest(`https://api.bot.qq.com${path}`, {
      headers,
      method: method ?? (body ? 'POST' : 'GET'),
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    })
    const text = await response.text()
    const result = text.trim() ? JSON.parse(text) : undefined
    const code = result?.code
    if (!response.ok || (code !== undefined && code !== 0 && code !== '0')) {
      const operation = path.endsWith('/files') ? 'media upload' : path.endsWith('/messages') ? 'message delivery' : 'request'
      throw new QQApiError(response.status, typeof code === 'number' || typeof code === 'string' ? code : undefined, operation)
    }
    if ((result === undefined || result === null) && !text.trim()) return {} as T
    if (result === undefined || result === null) throw new Error('QQ API returned an invalid response')
    return result as T
  }
}
