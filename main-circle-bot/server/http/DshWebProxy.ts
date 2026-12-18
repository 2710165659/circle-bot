import { request as httpRequest } from 'node:http'
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import type { ManagementAuth } from './ManagementAuth.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { dshConnection } from '../mcps/dsh/connection.js'

const cookieName = 'circle-dsh-session'
const hopHeaders = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']

export class DshWebProxy {
  private browserCookie?: { origin: string; value: string; expires: number }
  private browserAdmission?: Promise<void>
  private readonly active = new Map<Duplex | ServerResponse, string>()
  private readonly timer = setInterval(() => this.revokeExpired(), 10000)

  constructor(private readonly auth: ManagementAuth, private readonly config: MCPConfig) {
    this.timer.unref()
  }

  setCookie(res: ServerResponse, token = '') {
    const secure = res.req.headers.origin?.startsWith('https://') ? '; Secure' : ''
    res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/dsh; Max-Age=${token ? 28800 : 0}${secure}`)
  }

  private authorize(req: IncomingMessage, client: Duplex | ServerResponse) {
    const token = req.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
    const session = this.auth.authenticate(token)
    if (!token || !session || session.mustChange) return false
    this.active.set(client, token)
    client.once('close', () => this.active.delete(client))
    return true
  }

  revokeExpired() {
    for (const [client, token] of this.active) {
      if (!this.auth.authenticate(token)) client.destroy()
    }
  }

  private fail(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' })
    res.end(message)
  }

  private headers(req: IncomingMessage, target: URL, configured: Record<string, string>, upgrade = false) {
    const headers: OutgoingHttpHeaders = { ...req.headers }
    const connectionHeaders = String(req.headers.connection ?? '').split(',').map(value => value.trim().toLowerCase())
    for (const name of [...hopHeaders, ...connectionHeaders, 'authorization', 'cookie', 'forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for']) delete headers[name]
    for (const [key, value] of Object.entries(configured)) headers[key.toLowerCase()] = value
    if (this.browserCookie?.origin === target.origin) headers.cookie = this.browserCookie.value
    headers.host = target.host
    if (req.headers.origin) headers.origin = target.origin
    if (req.headers.referer) headers.referer = `${target.origin}/`
    if (upgrade) { headers.connection = 'Upgrade'; headers.upgrade = req.headers.upgrade }
    return headers
  }

  private target(req: IncomingMessage) {
    const connection = dshConnection(this.config.entries)
    if (!connection) throw new Error('DSH connection is not configured.')
    const parsed = new URL(req.url ?? '/', 'http://proxy.invalid')
    if (!parsed.pathname.startsWith('/dsh/')) throw new Error('Invalid DSH path.')
    const target = new URL(connection.base.origin)
    target.pathname = parsed.pathname.slice('/dsh'.length)
    target.search = parsed.search
    if (Number(target.port) === req.socket.localPort && ['127.0.0.1', 'localhost'].includes(target.hostname)) throw new Error('DSH proxy cannot target itself.')
    return { target, headers: connection.headers }
  }

  private async admitBrowser() {
    const connection = dshConnection(this.config.entries)
    if (!connection) throw new Error('DSH is not configured.')
    if (this.browserCookie?.origin === connection.base.origin && this.browserCookie.expires > Date.now()) return
    if (!this.browserAdmission) {
      this.browserAdmission = (async () => {
        const response = await fetch(new URL('/circle-api/browser/session', connection.base), { method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10000) })
        if (!response.ok) throw new Error('Unable to obtain DSH browser session.')
        const result = await response.json() as { url: string }
        const target = new URL(result.url)
        if (target.origin !== connection.base.origin) throw new Error('Invalid DSH browser origin.')
        const admission = await fetch(target, { headers: connection.headers, redirect: 'manual', signal: AbortSignal.timeout(10000) })
        const cookies = admission.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ')
        if (admission.status !== 303 || !cookies) throw new Error('DSH browser admission failed.')
        this.browserCookie = { origin: target.origin, value: cookies, expires: Date.now() + 3600000 }
      })().finally(() => { this.browserAdmission = undefined })
    }
    await this.browserAdmission
  }

  async handle(req: IncomingMessage, res: ServerResponse) {
    if (!this.authorize(req, res)) return this.fail(res, 401, '请先登录 Circle Bot 管理台。')
    const url = new URL(req.url ?? '/', 'http://proxy.invalid')
    if (url.pathname === '/dsh') {
      res.writeHead(308, { Location: `/dsh/${url.search}`, 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    try {
      await this.admitBrowser()
      if (res.destroyed) return
      const { target, headers } = this.target(req)
      const upstream = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { method: req.method, agent: false, headers: this.headers(req, target, headers) }, incoming => {
        const responseHeaders = { ...incoming.headers }
        for (const name of [...hopHeaders, 'set-cookie']) delete responseHeaders[name]
        responseHeaders['cache-control'] = 'no-store'
        responseHeaders['referrer-policy'] = 'no-referrer'
        if (responseHeaders.location) {
          const location = new URL(responseHeaders.location, target)
          if (location.origin === target.origin) responseHeaders.location = `/dsh${location.pathname}${location.search}${location.hash}`
        }
        res.writeHead(incoming.statusCode ?? 502, responseHeaders)
        incoming.pipe(res)
        incoming.on('error', () => res.destroy())
      })
      upstream.on('error', () => { if (!res.headersSent) this.fail(res, 502, '无法连接 DSH，请检查地址、令牌和服务状态。'); else res.destroy() })
      req.on('aborted', () => upstream.destroy())
      res.once('close', () => { if (!res.writableFinished) upstream.destroy() })
      req.pipe(upstream)
    } catch { this.fail(res, 502, 'DSH 代理配置无效，请检查地址。') }
  }

  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (!this.authorize(req, socket)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return
    }
    try {
      await this.admitBrowser()
      if (socket.destroyed) return
      const { target, headers } = this.target(req)
      const upstream = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { headers: this.headers(req, target, headers, true) })
      upstream.on('upgrade', (response, remote, remoteHead) => {
        if (socket.destroyed) return remote.destroy()
        socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers).filter(([name]) => name !== 'set-cookie').flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map(item => `${name}: ${item}\r\n`)).join('')}\r\n`)
        if (remoteHead.length) socket.write(remoteHead)
        if (head.length) remote.write(head)
        remote.pipe(socket)
        socket.pipe(remote)
        remote.on('error', () => socket.destroy())
        socket.on('close', () => remote.destroy())
        remote.on('close', () => socket.destroy())
      })
      upstream.on('response', response => { socket.end(`HTTP/1.1 ${response.statusCode ?? 502} Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); response.resume() })
      upstream.on('error', () => socket.destroy())
      socket.on('error', () => upstream.destroy())
      socket.once('close', () => upstream.destroy())
      upstream.end()
    } catch { socket.destroy() }
  }

  close() {
    clearInterval(this.timer)
    for (const client of this.active.keys()) client.destroy()
    this.active.clear()
  }
}
