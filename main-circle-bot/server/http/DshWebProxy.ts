import { randomBytes } from 'node:crypto'
import { listenHost, publicOrigin } from './publicOrigin.js'
import { createServer, request as httpRequest } from 'node:http'
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import type { ManagementAuth } from './ManagementAuth.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { dshConnection } from '../mcps/dsh/connection.js'

const cookieName = 'circle-dsh-session'
const launchPath = '/__circle_dsh_launch'
const hopHeaders = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']

export class DshWebProxy {
  readonly server = createServer((req, res) => { void this.handle(req, res).catch(() => { if (!res.headersSent) this.fail(res, 502, 'DSH 网页认证失败。'); else res.destroy() }) })
  private browserCookie?: { origin: string; value: string; expires: number }
  private browserAdmission?: Promise<void>
  private readonly tickets = new Map<string, { token: string; expires: number }>()
  private readonly sessions = new Map<string, { token: string; expires: number }>()
  private readonly sockets = new Set<Duplex>()
  private readonly timer = setInterval(() => {
    for (const map of [this.tickets, this.sessions]) for (const [key, value] of map) if (value.expires <= Date.now() || !this.auth.authenticate(value.token)) map.delete(key)
  }, 60000)

  constructor(private readonly auth: ManagementAuth, private readonly config: MCPConfig) {
    this.timer.unref()
    this.server.on('upgrade', (req, socket, head) => void this.upgrade(req, socket, head).catch(() => socket.destroy()))
    this.server.on('connection', socket => { this.sockets.add(socket); socket.once('close', () => this.sockets.delete(socket)) })
  }

  async listen(port: number) {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(port, listenHost, () => { this.server.off('error', reject); resolve() })
    })
  }

  launch(token: string, hostname: string) {
    const session = this.auth.authenticate(token)
    if (!session || session.mustChange) throw new Error('请先登录管理台并完成密码设置。')
    if (!dshConnection(this.config.entries)) throw new Error('请先配置 DSH 地址与 API 令牌。')
    const origin = this.origin(hostname)
    if (!origin) throw new Error('请通过配置的管理台地址打开 DSH。')
    const ticket = randomBytes(32).toString('base64url')
    this.tickets.set(ticket, { token, expires: Date.now() + 30000 })
    return `${origin}${launchPath}?ticket=${ticket}`
  }

  private origin(hostname: string) {
    const address = this.server.address()
    if (!address || typeof address === 'string') return
    const url = publicOrigin?.hostname === hostname ? new URL(publicOrigin) :
      ['127.0.0.1', 'localhost'].includes(hostname) ? new URL(`http://${hostname}`) : undefined
    if (!url) return
    url.port = String(address.port)
    return url.origin
  }

  private validHost(req: IncomingMessage) {
    try {
      const host = req.headers.host
      const origin = this.origin(new URL(`http://${host}`).hostname)
      return !!origin && new URL(origin).host === host && (!req.headers.origin || req.headers.origin === origin)
    } catch { return false }
  }

  private authorized(req: IncomingMessage) {
    const value = req.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
    const saved = value ? this.sessions.get(value) : undefined
    if (!saved || saved.expires <= Date.now()) return false
    const session = this.auth.authenticate(saved.token)
    return !!session && !session.mustChange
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
    const path = req.url ?? '/'
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid request target.')
    const target = new URL(connection.base.origin)
    const parsed = new URL(path, 'http://proxy.invalid')
    target.pathname = parsed.pathname
    target.search = parsed.search
    const address = this.server.address()
    if (address && typeof address !== 'string' && Number(target.port) === address.port && ['127.0.0.1', 'localhost'].includes(target.hostname)) throw new Error('DSH proxy cannot target itself.')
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

  private async handle(req: IncomingMessage, res: ServerResponse) {
    if (!this.validHost(req)) return this.fail(res, 403, '无效的代理访问地址。')
    const url = new URL(req.url ?? '/', 'http://proxy.invalid')
    if (url.pathname === launchPath) {
      const ticket = url.searchParams.get('ticket') ?? ''
      const saved = this.tickets.get(ticket)
      this.tickets.delete(ticket)
      const session = saved && saved.expires > Date.now() && this.auth.authenticate(saved.token)
      if (req.method !== 'GET' || !saved || !session || session.mustChange) return this.fail(res, 401, '访问链接已失效，请从 Circle Bot 管理台重新打开 DSH。')
      const key = randomBytes(32).toString('base64url')
      this.sessions.set(key, { token: saved.token, expires: Date.now() + 8 * 3600000 })
      const secure = publicOrigin?.protocol === 'https:' && new URL(`http://${req.headers.host}`).hostname === publicOrigin.hostname
      res.writeHead(303, { Location: '/', 'Set-Cookie': `${cookieName}=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure ? '; Secure' : ''}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      res.end()
      return
    }
    if (!this.authorized(req)) return this.fail(res, 401, '请从 Circle Bot 管理台右上角打开 DSH。')
    if (req.headers['sec-fetch-site'] === 'cross-site') return this.fail(res, 403, '请求来源不被允许。')
    try {
      await this.admitBrowser()
      const { target, headers } = this.target(req)
      const upstream = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { method: req.method, agent: false, headers: this.headers(req, target, headers) }, incoming => {
        const responseHeaders = { ...incoming.headers }
        for (const name of [...hopHeaders, 'set-cookie']) delete responseHeaders[name]
        responseHeaders['cache-control'] = 'no-store'
        responseHeaders['referrer-policy'] = 'no-referrer'
        if (responseHeaders.location) {
          const location = new URL(responseHeaders.location, target)
          if (location.origin === target.origin) responseHeaders.location = `${location.pathname}${location.search}${location.hash}`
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

  private async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (!this.validHost(req) || !this.authorized(req)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return
    }
    try {
      await this.admitBrowser()
      const { target, headers } = this.target(req)
      const upstream = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, { headers: this.headers(req, target, headers, true) })
      upstream.on('upgrade', (response, remote, remoteHead) => {
        this.sockets.add(remote)
        remote.once('close', () => this.sockets.delete(remote))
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
      upstream.end()
    } catch { socket.destroy() }
  }

  async close() {
    clearInterval(this.timer)
    this.tickets.clear()
    this.sessions.clear()
    for (const socket of this.sockets) socket.destroy()
    await new Promise<void>(resolve => this.server.close(() => resolve()))
  }
}
