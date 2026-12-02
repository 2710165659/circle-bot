import type { AccessToken } from './model/AccessToken.js'
import type { Credentials } from './model/Credentials.js'

export class QQApiError extends Error {
  constructor(readonly status: number, readonly code?: number | string) {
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
      throw new QQApiError(response.status, typeof code === 'number' || typeof code === 'string' ? code : undefined)
    }
    if ((result === undefined || result === null) && !text.trim()) return {} as T
    if (result === undefined || result === null) throw new Error('QQ API returned an invalid response')
    return result as T
  }
}
