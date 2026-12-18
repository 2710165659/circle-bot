import { BotQrConnections } from './BotQrConnections.js'
import { managementQueries } from './managementQueries.js'
import type { ScheduledMessages } from '../mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import { configurationRoutes } from './configurationRoutes.js'
import type { DshIntegration } from '../mcps/dsh/DshIntegration.js'
import type { DshWebProxy } from './DshWebProxy.js'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GroupAgent } from '../custom-agent/GroupAgent.js'
import type { AIConfig } from '../custom-agent/AIConfig.js'
import type { BotConfig as BotRuntimeConfig } from '../custom-agent/BotConfig.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import type { MessageStore } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { BotConfig } from '../config/BotConfig.js'
import type { ConversationDirectory } from '../storage/ConversationDirectory.js'
import type { createBot } from '../services/bot.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'
import type { loadWebAssets } from './WebAssets.js'
import { header, json, rawBody, sameOrigin } from './http.js'
import type { ManagementAuth } from './ManagementAuth.js'
import type { LiveUpdates } from './LiveUpdates.js'

export interface ManagementServices {
  dsh: DshIntegration
  dshWeb: DshWebProxy
  schedules: ScheduledMessages
  assets: Awaited<ReturnType<typeof loadWebAssets>>
  auth: ManagementAuth
  aiConfig: AIConfig
  botRuntimeConfig: BotRuntimeConfig
  bot: ReturnType<typeof createBot>
  botConfig: BotConfig
  directory: ConversationDirectory
  groupAgent: GroupAgent
  mcpConfig: MCPConfig
  skillLibrary: SkillLibrary
  store: MessageStore
  updates: LiveUpdates
}

export function createManagementServer(services: ManagementServices) {
  const { dshWeb, assets, auth, bot, updates } = services
  const scans = new BotQrConnections()
  let mutation: Promise<unknown> = Promise.resolve()

  function serialize<T>(action: () => Promise<T>): Promise<T> {
    const pending = mutation.then(action)
    mutation = pending.catch(() => {})
    return pending
  }

  async function route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (request.method === 'POST' && url.pathname === '/qq/events' && bot.webhookEnabled()) return bot.handleWebhook(request, response)

    if (!sameOrigin(request)) return json(response, 403, { error: '请求来源不被允许。' })
    if (url.pathname === '/dsh' || url.pathname.startsWith('/dsh/')) return dshWeb.handle(request, response)
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: blob: data:; frame-ancestors 'none'; base-uri 'none'")
    const asset = assets.get(url.pathname)
    if (request.method === 'GET' && asset) {
      response.writeHead(200, { 'Content-Type': asset.type })
      response.end(asset.content)
      return
    }
    const token = header(request, 'authorization')?.replace(/^Bearer\s+/i, '')
    if (request.method === 'POST' && url.pathname === '/api/login') {
      try {
        const body = JSON.parse((await rawBody(request)).toString('utf8'))
        const result = await auth.login(body?.password)
        if (result) dshWeb.setCookie(response, result.token)
        return result ? json(response, 200, result) : json(response, 401, { error: '密码不正确。' })
      } catch { return json(response, 400, { error: '登录请求无效。' }) }
    }
    const session = auth.authenticate(token)
    if (request.method === 'GET' && url.pathname === '/api/auth') return json(response, 200, { authenticated: !!session, mustChange: session?.mustChange ?? false })
    if (request.method === 'POST' && url.pathname === '/api/password') {
      if (!session) return json(response, 401, { error: '请先登录。' })
      try {
        const body = JSON.parse((await rawBody(request)).toString('utf8'))
        const nextToken = await auth.changePassword(body?.currentPassword, body?.newPassword)
        scans.clear()
        dshWeb.revokeExpired()
        dshWeb.setCookie(response, nextToken)
        return json(response, 200, { token: nextToken, mustChange: false })
      } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : '密码修改失败。' }) }
    }
    if (request.method === 'POST' && url.pathname === '/api/logout') {
      if (session) {
        scans.close(session.key)
        await auth.logout(session.key)
      }
      dshWeb.revokeExpired()
      dshWeb.setCookie(response)
      return json(response, 200, { loggedOut: true })
    }
    if (!session) return json(response, 401, { error: '请先登录。' })
    if (session.mustChange) return json(response, 403, { error: '请先修改初始密码。' })
    if (request.method === 'POST' && url.pathname === '/api/bots/qr') {
      return scans.handle(request, response, session.key, bot, serialize)
    }
    if (request.method === 'POST' && url.pathname === '/api/dsh/launch') {
      dshWeb.setCookie(response, token)
      return json(response, 200, { url: '/dsh/' })
    }
    if (request.method === 'GET') return managementQueries(response, url, services)
    if (request.method === 'POST') {
      if ((url.pathname.startsWith('/api/ai') || url.pathname.startsWith('/api/mcp') || url.pathname.startsWith('/api/skills') || url.pathname.startsWith('/api/bot-config')) && !header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
      return configurationRoutes(request, response, url, services, serialize)
    }
    json(response, 404, { error: '页面不存在' })
  }

  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    void route(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { error: '服务暂时不可用' })
      else response.end()
    })
  })
  server.on('close', () => scans.clear())
  server.on('upgrade', (request, socket, head) => {
    if (!sameOrigin(request)) return socket.destroy()
    const url = URL.parse(request.url ?? '/', 'http://localhost')
    if (!url) return socket.destroy()
    if (url.pathname.startsWith('/dsh/')) return void dshWeb.upgrade(request, socket, head)
    updates.upgrade(request, socket, head, url)
  })
  return server
}
