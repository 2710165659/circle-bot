import { workspaceTools } from '../../shared/workspaceTools.js'
import { dshTools } from '../../shared/dshTools.js'
import type { DshWebProxy } from './DshWebProxy.js'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { imageUrl } from '../../shared/imageUrl.js'
import { fetchModels } from '../custom-agent/fetchModels.js'
import { generateReply } from '../custom-agent/GroupAgent.js'
import type { GroupAgent } from '../custom-agent/GroupAgent.js'
import { contextReferences, trajectoryContext } from '../custom-agent/trajectoryContext.js'
import type { AIConfig } from '../custom-agent/AIConfig.js'
import type { BotConfig as BotRuntimeConfig } from '../custom-agent/BotConfig.js'
import { qqTools } from '../mcps/qqbot-mcp-bridge/tools.js'
import { connectRemote, listTools } from '../mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { mcpToolKey } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import type { MessageStore } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import { deepSeekTools } from '../mcps/ds-api-mcp/tools.js'
import type { BotConfig } from '../config/BotConfig.js'
import type { ConversationDirectory } from '../storage/ConversationDirectory.js'
import type { createBot } from '../services/bot.js'
import { maxSkillBytes } from '../storage/SkillLibrary.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'
import type { loadWebAssets } from './WebAssets.js'
import { header, json, rawBody } from './http.js'
import type { ManagementAuth } from './ManagementAuth.js'
import type { LiveUpdates } from './LiveUpdates.js'

interface Dependencies {
  dshWeb: DshWebProxy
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

export function createManagementServer({ dshWeb, assets, auth, aiConfig, botRuntimeConfig, bot, botConfig, directory, groupAgent, mcpConfig, skillLibrary, store, updates }: Dependencies) {
  let mutation: Promise<unknown> = Promise.resolve()

  function serialize<T>(action: () => Promise<T>): Promise<T> {
    const pending = mutation.then(action)
    mutation = pending.catch(() => {})
    return pending
  }

  async function route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (request.method === 'POST' && url.pathname === '/qq/events' && bot.webhookEnabled()) return bot.handleWebhook(request, response)

    const host = request.headers.host
    if (!host || !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) || request.headers['sec-fetch-site'] === 'cross-site') {
      return json(response, 403, { error: '管理页仅供本地访问' })
    }
    const token = header(request, 'authorization')?.replace(/^Bearer\s+/i, '')
    if (request.method === 'POST' && url.pathname === '/api/login') {
      try {
        const body = JSON.parse((await rawBody(request)).toString('utf8'))
        const result = await auth.login(body?.password)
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
        return json(response, 200, { token: nextToken, mustChange: false })
      } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : '密码修改失败。' }) }
    }
    if (request.method === 'POST' && url.pathname === '/api/logout') {
      if (session) await auth.logout(session.key)
      return json(response, 200, { loggedOut: true })
    }
    if (!session) return json(response, 401, { error: '请先登录。' })
    if (session?.mustChange && url.pathname.startsWith('/api/') && !['/api/auth', '/api/password', '/api/logout'].includes(url.pathname)) return json(response, 403, { error: '请先修改初始密码。' })
    if (request.method === 'POST' && url.pathname === '/api/dsh/launch') {
      try { return json(response, 200, { url: dshWeb.launch(token!, new URL(`http://${host}`).hostname) }) }
      catch (error) { return json(response, 503, { error: error instanceof Error ? error.message : 'DSH 网页暂时不可用。' }) }
    }
    const asset = assets.get(url.pathname)
    if (request.method === 'GET') {
      if (url.pathname === '/api/avatar') {
        const source = imageUrl(url.searchParams.get('url'))
        const appId = bot.appId()
        const known = source && (source === bot.accountAvatar()
          || Object.values(bot.messages).some(entries => entries.some(entry => entry.avatar === source))
          || (appId && (store.hasAvatar(appId, source) || directory.list(appId).some(contact => contact.avatar === source))))
        if (!known) return json(response, 404, { error: '头像不存在。' })
        const image = await fetch(source, { signal: AbortSignal.timeout(12_000) })
        const type = image.headers.get('content-type') ?? ''
        if (!image.ok || !type.startsWith('image/')) return json(response, 502, { error: '头像获取失败。' })
        const bytes = Buffer.from(await image.arrayBuffer())
        if (bytes.length > 4 * 1024 * 1024) return json(response, 413, { error: '头像文件过大。' })
        response.writeHead(200, { 'Content-Type': type })
        response.end(bytes)
        return
      }
      if (url.pathname === '/api/bots') return json(response, 200, { bots: botConfig.list() })
      if (url.pathname === '/api/status') return json(response, 200, await bot.getStatus(url.searchParams.get('refresh') === '1'))
      if (url.pathname === '/api/skills') return json(response, 200, { skills: await skillLibrary.list() })
      if (url.pathname === '/api/skills/download') {
        try {
          const { skill, content } = await skillLibrary.read(url.searchParams.get('id') ?? '')
          const filename = encodeURIComponent(skill.filename).replace(/['()*]/g, value => `%${value.charCodeAt(0).toString(16)}`)
          response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${filename}` })
          response.end(content)
          return
        } catch { return json(response, 404, { error: 'Skill 文件不存在。' }) }
      }
      if (url.pathname === '/api/mcp/tools') return json(response, 200, { tools: qqTools.map(({ name, description }) => ({ name, description })) })
      if (url.pathname === '/api/conversation-contacts') {
        const appId = bot.appId()
        return json(response, 200, { contacts: appId ? directory.list(appId) : [] })
      }
      if (url.pathname === '/api/mcp') return json(response, 200, mcpConfig.publicSettings())
      if (url.pathname === '/api/mcp/deepseek') return json(response, 200, await mcpConfig.publicDeepSeekSettings())
      if (url.pathname === '/api/ai') return json(response, 200, { entries: aiConfig.publicSettings(), error: groupAgent.error })
      if (url.pathname === '/api/bot-config') return json(response, 200, {
        entries: botRuntimeConfig.entries, models: aiConfig.publicSettings(), error: groupAgent.error,
        tools: [
          ...dshTools.map(tool => ({ id: mcpToolKey('dsh', tool.name), name: tool.name, description: tool.description })),
          ...workspaceTools.map(tool => ({ id: mcpToolKey('workspace', tool.name), name: tool.name, description: tool.description })),
          ...qqTools.map(tool => ({ id: mcpToolKey('qq', tool.name), name: tool.name, description: tool.description })),
          ...(await mcpConfig.deepSeekSettings())?.apiKey ? deepSeekTools.map(tool => ({ id: mcpToolKey('deepseek', tool.name), name: tool.name, description: tool.description })) : [],
          ...mcpConfig.entries.filter(entry => entry.transport !== 'builtin').flatMap(entry => (entry.catalog ?? []).map(tool => ({ id: mcpToolKey(entry.id, tool.name), name: tool.name, description: `${entry.name} · ${tool.description ?? tool.name}` }))),
        ],
        contacts: directory.list(bot.appId() ?? ''),
      })
      if (url.pathname === '/api/trajectory' || url.pathname === '/api/trajectory/event') {
        const kind = url.searchParams.get('kind')
        const target = url.searchParams.get('target')
        const appId = bot.appId()
        const scope = appId && target && (kind === 'group' || kind === 'private') ? { appId, kind, target } as const : undefined
        const context = scope ? groupAgent.context(scope) : []
        if (url.pathname === '/api/trajectory') return json(response, 200, { entries: scope ? trajectoryContext(store, scope, context) : [] })
        const id = Number(url.searchParams.get('id'))
        const detail = scope && Number.isSafeInteger(id) && id > 0 ? store.trajectory.detail(scope, id, contextReferences(context)) : undefined
        return detail ? json(response, 200, detail) : json(response, 404, { error: '轨迹事件不存在。' })
      }
      if (url.pathname === '/api/messages') {
        const kind = url.searchParams.get('kind')
        if (kind !== 'group' && kind !== 'private') return json(response, 400, { error: '请选择会话类型' })
        const target = url.searchParams.get('target')
        const appId = bot.appId()
        if (target) return json(response, 200, appId ? store.history({ appId, kind, target }, url.searchParams.get('before') ?? undefined) : { messages: [] })
        return json(response, 200, { messages: bot.messages[kind] })
      }
      if (asset) {
        response.writeHead(200, { 'Content-Type': asset.type })
        response.end(asset.content)
        return
      }
    }
    if (request.method === 'POST') {
      const origin = header(request, 'origin')
      if (origin && origin !== `http://${request.headers.host}`) return json(response, 403, { error: '请通过管理页操作。' })
      if ((url.pathname.startsWith('/api/ai') || url.pathname.startsWith('/api/mcp') || url.pathname.startsWith('/api/skills') || url.pathname.startsWith('/api/bot-config')) && !header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
      if (url.pathname === '/api/skills' || url.pathname === '/api/skills/delete') return serialize(async () => {
        try {
          const body = JSON.parse((await rawBody(request, Math.ceil(maxSkillBytes / 3) * 4 + 4096)).toString('utf8'))
          if (url.pathname === '/api/skills') return json(response, 200, await skillLibrary.save(body))
          await skillLibrary.remove(body?.id)
          return json(response, 200, { deleted: true })
        } catch (error) {
          if (error instanceof Error && error.message === 'Callback exceeds size limit') return json(response, 413, { error: 'Skill 文件不能超过 10 MB。' })
          return json(response, 400, { error: 'Skill 保存或删除失败，请检查名称与文件。' })
        }
      })
      if (url.pathname === '/api/conversation-contacts/label') return serialize(async () => {
        if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
        const appId = bot.appId()
        try {
          const { kind, id, remark } = JSON.parse((await rawBody(request)).toString('utf8'))
          if ((kind !== 'group' && kind !== 'private') || typeof id !== 'string' || typeof remark !== 'string' || remark.trim().length > 100) return json(response, 400, { error: '请填写有效的会话备注。' })
          if (!appId || !directory.setRemark(appId, kind, id, remark.trim())) return json(response, 404, { error: '当前机器人找不到该会话。' })
          return json(response, 200, { contacts: directory.list(appId) })
        } catch { return json(response, 400, { error: '会话备注保存失败。' }) }
      })
      if (url.pathname === '/api/mcp/deepseek') return serialize(async () => {
        try {
          const body = JSON.parse((await rawBody(request)).toString('utf8'))
          await mcpConfig.saveDeepSeek(body)
          return json(response, 200, await mcpConfig.publicDeepSeekSettings())
        } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'DeepSeek 设置保存失败。' }) }
      })
      if (url.pathname === '/api/mcp' || url.pathname === '/api/mcp/discover') return serialize(async () => {
        let body: unknown
        try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'MCP 配置格式错误。' }) }
        try {
          if (url.pathname === '/api/mcp') {
            await mcpConfig.save(body)
            return json(response, 200, mcpConfig.publicSettings())
          }
          const entries = mcpConfig.entries
          const id = (body as { id?: string } | null)?.id
          const entry = entries.find(item => item.id === id)
          if (!entry) return json(response, 404, { error: 'MCP 服务不存在。' })
          if (entry.transport === 'builtin') return json(response, 200, mcpConfig.publicSettings())
          const client = await connectRemote(entry)
          try {
            const catalog = (await listTools(client)).map(({ name, description }) => ({ name, description }))
            await mcpConfig.save({ entries: entries.map(item => item.id === entry.id ? { ...item, catalog } : item) })
            return json(response, 200, mcpConfig.publicSettings())
          } finally { await client.close() }
        } catch { return json(response, 400, { error: 'MCP 配置或工具发现失败，请检查地址与认证信息。' }) }
      })
      if (url.pathname === '/api/bots') return serialize(() => bot.configure(request, response))
      if (url.pathname === '/api/ai' || url.pathname === '/api/ai/edit' || url.pathname === '/api/ai/delete') return serialize(async () => {
        const deleting = url.pathname === '/api/ai/delete'
        let body: unknown
        try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'AI 配置格式错误。' }) }
        if (deleting) {
          const id = (body as { id?: unknown }).id
          if (typeof id !== 'string' || !aiConfig.get(id)) return json(response, 404, { error: '模型不存在。' })
          if (botRuntimeConfig.entries.some(entry => entry.modelId === id)) return json(response, 409, { error: '有 BOT 配置正在使用该模型。' })
          await aiConfig.remove(id)
        } else {
          let saved
          try { saved = await aiConfig.saveOne(body) } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'AI 配置格式错误。' }) }
          groupAgent.reset()
          return json(response, 200, { entry: aiConfig.publicSettings().find(entry => entry.id === saved.id), entries: aiConfig.publicSettings() })
        }
        groupAgent.reset()
        return json(response, 200, { entries: aiConfig.publicSettings() })
      })
      if (url.pathname === '/api/bot-config') return serialize(async () => {
        try {
          await botRuntimeConfig.save(JSON.parse((await rawBody(request)).toString('utf8')), aiConfig, mcpConfig, !!(await mcpConfig.deepSeekSettings())?.apiKey, (await skillLibrary.list()).map(skill => skill.id))
          groupAgent.reset()
          return json(response, 200, { entries: botRuntimeConfig.entries })
        } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'BOT 配置保存失败。' }) }
      })
      if (url.pathname === '/api/ai/test' || url.pathname === '/api/ai/models') {
        let body: unknown
        try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'AI 配置格式错误。' }) }
        let settings
        try { settings = aiConfig.parseInput(body, url.pathname !== '/api/ai/models') } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'AI 配置格式错误。' }) }
        try {
          if (url.pathname === '/api/ai/models') return json(response, 200, { models: await fetchModels(settings) })
          await generateReply(settings, [{ role: 'user', text: '请只回复：连接成功', timestamp: Date.now() }], new AbortController().signal)
          return json(response, 200, { connected: true })
        } catch {
          return json(response, 502, { error: url.pathname === '/api/ai/models' ? '抓取模型失败，请检查 API 地址、密钥及供应商的模型列表接口。' : '模型连接失败，请检查 API 地址、密钥和模型。' })
        }
      }
      if (url.pathname === '/api/bots/logout') {
        if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页操作。' })
        return serialize(() => bot.logout(response))
      }
    }
    json(response, 404, { error: '页面不存在' })
  }

  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: blob:; frame-ancestors 'none'; base-uri 'none'")
    void route(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { error: '服务暂时不可用' })
      else response.end()
    })
  })
  updates.attach(server)
  return server
}
