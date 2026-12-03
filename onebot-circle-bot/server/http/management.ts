import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { imageUrl } from '../../shared/imageUrl.js'
import { fetchModels } from '../custom-agent/fetchModels.js'
import { generateReply } from '../custom-agent/GroupAgent.js'
import type { GroupAgent } from '../custom-agent/GroupAgent.js'
import { contextReferences, trajectoryContext } from '../custom-agent/trajectoryContext.js'
import type { AIConfig } from '../custom-agent/AIConfig.js'
import type { ConversationConfig } from '../custom-agent/ConversationConfig.js'
import { qqTools } from '../qqbot-mcp-bridge/tools.js'
import { connectRemote, listTools } from '../qqbot-mcp-bridge/MCPRuntime.js'
import { mcpToolKey } from '../qqbot-mcp-bridge/MCPConfig.js'
import type { MCPConfig } from '../qqbot-mcp-bridge/MCPConfig.js'
import type { MessageStore } from '../qqbot-mcp-bridge/MessageStore.js'
import type { BotConfig } from '../config/BotConfig.js'
import type { ConversationDirectory } from '../storage/ConversationDirectory.js'
import type { createBot } from '../services/bot.js'
import { maxSkillBytes } from '../storage/SkillLibrary.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'
import type { loadWebAssets } from './WebAssets.js'
import { header, json, rawBody } from './http.js'

interface Dependencies {
  assets: Awaited<ReturnType<typeof loadWebAssets>>
  aiConfig: AIConfig
  bot: ReturnType<typeof createBot>
  botConfig: BotConfig
  conversationConfig: ConversationConfig
  directory: ConversationDirectory
  groupAgent: GroupAgent
  mcpConfig: MCPConfig
  skillLibrary: SkillLibrary
  store: MessageStore
}

export function createManagementServer({ assets, aiConfig, bot, botConfig, conversationConfig, directory, groupAgent, mcpConfig, skillLibrary, store }: Dependencies) {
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
      if (url.pathname === '/api/conversations') return json(response, 200, conversationConfig.settings)
      if (url.pathname === '/api/mcp') return json(response, 200, mcpConfig.publicSettings())
      if (url.pathname === '/api/ai') return json(response, 200, { entry: aiConfig.publicSettings(), error: groupAgent.error })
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
      const asset = assets.get(url.pathname)
      if (asset) {
        response.writeHead(200, { 'Content-Type': asset.type })
        response.end(asset.content)
        return
      }
    }
    if (request.method === 'POST') {
      const origin = header(request, 'origin')
      if (origin && origin !== `http://${request.headers.host}`) return json(response, 403, { error: '请通过管理页操作。' })
      if ((url.pathname.startsWith('/api/ai') || url.pathname.startsWith('/api/mcp') || url.pathname.startsWith('/api/skills')) && !header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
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
          const { id, name } = JSON.parse((await rawBody(request)).toString('utf8'))
          if (typeof id !== 'string' || typeof name !== 'string' || name.trim().length > 100) return json(response, 400, { error: '请填写有效的群聊名称。' })
          if (!appId || !directory.renameGroup(appId, id, name.trim())) return json(response, 404, { error: '当前机器人找不到该群聊。' })
          return json(response, 200, { contacts: directory.list(appId) })
        } catch { return json(response, 400, { error: '群聊名称保存失败。' }) }
      })
      if (url.pathname === '/api/conversations/assignment') return serialize(async () => {
        if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
        try {
          await conversationConfig.assign(JSON.parse((await rawBody(request)).toString('utf8')))
          return json(response, 200, { saved: true })
        } catch (error) { return json(response, 400, { error: error instanceof Error && error.constructor === Error ? error.message : '授权保存失败。' }) }
      })
      if (url.pathname === '/api/conversations') return serialize(async () => {
        if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交配置。' })
        try {
          await conversationConfig.save(JSON.parse((await rawBody(request)).toString('utf8')), async () => [
            ...mcpConfig.entries.flatMap(entry => entry.transport === 'builtin'
              ? qqTools.map(tool => mcpToolKey(entry.id, tool.name))
              : [mcpToolKey(entry.id)]),
            ...(await skillLibrary.list()).map(skill => `skill:${skill.id}`),
          ])
          return json(response, 200, conversationConfig.settings)
        } catch (error) { return json(response, 400, { error: error instanceof Error && error.constructor === Error ? error.message : '会话配置保存失败。' }) }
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
      if (url.pathname === '/api/ai' || url.pathname === '/api/ai/edit') return serialize(async () => {
        const editing = url.pathname === '/api/ai/edit'
        if (editing && !aiConfig.settings) return json(response, 404, { error: '请先添加模型。' })
        if (!editing && aiConfig.settings) return json(response, 409, { error: '仅允许一个 AI 接入，可编辑现有条目。' })
        let body: unknown
        try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'AI 配置格式错误。' }) }
        let settings
        try { settings = aiConfig.parse(body) } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'AI 配置格式错误。' }) }
        await aiConfig.save(settings)
        if (!editing) groupAgent.reset()
        return json(response, 200, { entry: aiConfig.publicSettings() })
      })
      if (url.pathname === '/api/ai/multimodal') return serialize(async () => {
        if (!aiConfig.settings) return json(response, 404, { error: '请先添加模型。' })
        let enabled: unknown
        try { enabled = JSON.parse((await rawBody(request)).toString('utf8'))?.enabled }
        catch { return json(response, 400, { error: '多模态配置无效。' }) }
        if (typeof enabled !== 'boolean') return json(response, 400, { error: '多模态配置无效。' })
        await aiConfig.save({ ...aiConfig.settings, multimodal: enabled })
        return json(response, 200, { entry: aiConfig.publicSettings() })
      })
      if (url.pathname === '/api/ai/delete') return serialize(async () => {
        await aiConfig.save(undefined)
        groupAgent.reset()
        return json(response, 200, { deleted: true })
      })
      if (url.pathname === '/api/ai/test' || url.pathname === '/api/ai/models') {
        let body: unknown
        try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'AI 配置格式错误。' }) }
        let settings
        try { settings = aiConfig.parse(body, url.pathname !== '/api/ai/models') } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'AI 配置格式错误。' }) }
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

  return createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: blob:; frame-ancestors 'none'; base-uri 'none'")
    void route(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { error: '服务暂时不可用' })
      else response.end()
    })
  })
}
