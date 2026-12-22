import { json } from './http.js'
import { messageActivity, tokenActivity, week } from '../storage/messageActivity.js'
import { imageUrl } from '../../shared/imageUrl.js'
import { contextPage, contextReferences } from '../custom-agent/trajectoryContext.js'
import { contextImage } from '../custom-agent/contextImages.js'
import { qqTools } from '../mcps/qqbot-mcp-bridge/tools.js'
import { mcpToolKey } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { deepSeekTools } from '../mcps/ds-api-mcp/tools.js'
import { groupTools, serviceGroup } from '../../shared/toolGroups.js'
import type { ServerResponse } from 'node:http'
import type { ManagementServices } from './management.js'

export async function managementQueries(response: ServerResponse, url: URL, services: ManagementServices) {
  const { aiConfig, botRuntimeConfig, bot, botConfig, directory, groupAgent, mcpConfig, skillLibrary, store } = services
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
  if (url.pathname === '/api/dsh/tokens') {
    const appId = bot.appId()
    if (!appId || url.searchParams.get('appId') !== appId) return json(response, 409, { error: '机器人已切换，请刷新列表。' })
    try { return json(response, 200, await services.dsh.tokens(appId, week(Date.now()).dates)) }
    catch { return json(response, 503, { error: '暂时无法获取 DSH 用量。' }) }
  }
  if (url.pathname === '/api/status') {
    const status = await bot.getStatus(url.searchParams.get('refresh') === '1')
    const now = Date.now()
    return json(response, 200, {
      ...status,
      activity: messageActivity(store.db, status.appId, now),
      tokens: tokenActivity(store.db, status.appId, now),
      resources: {
        models: aiConfig.entries.length,
        services: new Set(mcpConfig.entries.filter(entry => entry.enabled).map(entry => serviceGroup(entry.id, entry.name).id)).size,
        skills: await skillLibrary.count(),
        enabled: botRuntimeConfig.entries.filter(entry => entry.enabled).length,
        total: botRuntimeConfig.entries.length,
      },
    })
  }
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
    return json(response, 200, { appId, contacts: appId ? directory.list(appId) : [] })
  }
  if (url.pathname === '/api/mcp') return json(response, 200, mcpConfig.publicSettings())
  if (url.pathname === '/api/mcp/deepseek') return json(response, 200, mcpConfig.publicDeepSeekSettings())
  if (url.pathname === '/api/mcp/image') return json(response, 200, mcpConfig.publicImageSettings())
  if (url.pathname === '/api/ai') return json(response, 200, { entries: aiConfig.publicSettings(), error: groupAgent.error })
  if (url.pathname === '/api/bot-config') {
    const deepSeek = mcpConfig.deepSeekSettings()?.apiKey ? deepSeekTools : []
    const tools = mcpConfig.entries.flatMap(entry => {
      if (entry.id === 'image' && !mcpConfig.imageSettings()?.apiKey) return []
      const catalog: readonly { name: string; description?: string }[] = entry.id === 'qq' ? qqTools : entry.id === 'deepseek' ? deepSeek : entry.catalog ?? []
      const service = serviceGroup(entry.id, entry.name)
      const groups = groupTools(catalog, entry.transport === 'builtin')
      return groups.map(({ family, members, name, description }) => ({
        id: mcpToolKey(entry.id, name), name, description,
        serviceId: service.id, serviceName: service.name,
        actions: family && members.map(tool => ({ id: mcpToolKey(entry.id, tool.name), label: tool.description ?? family.actions[tool.name] })),
      }))
    })
    return json(response, 200, {
      skills: await skillLibrary.list(), entries: botRuntimeConfig.entries, models: aiConfig.publicSettings(), error: groupAgent.error,
      tools, contacts: directory.list(bot.appId() ?? ''),
    })
  }
  if (['/api/memories', '/api/model-tasks', '/api/scheduled-messages'].includes(url.pathname)) {
    const appId = bot.appId()
    if (url.searchParams.has('appId') && url.searchParams.get('appId') !== appId) return json(response, 409, { error: '机器人已切换，请刷新列表。' })
    const kind = url.searchParams.get('kind')
    const target = url.searchParams.get('target')
    if (!appId) return json(response, 200, [])
    if ((kind !== null || target !== null) && (!target || (kind !== 'group' && kind !== 'private'))) {
      return json(response, 400, { error: '请选择会话。' })
    }
    const scope = kind && target ? { appId, kind, target } as const : { appId }
    if (url.pathname === '/api/scheduled-messages') return json(response, 200, services.schedules.records(scope))
    return json(response, 200, url.pathname === '/api/memories' ? store.data.memories(scope) : store.data.tasks(scope))
  }
  if (url.pathname === '/api/trajectory' || url.pathname === '/api/trajectory/event' || url.pathname === '/api/trajectory/image') {
    const kind = url.searchParams.get('kind')
    const target = url.searchParams.get('target')
    const appId = bot.appId()
    const scope = appId && target && (kind === 'group' || kind === 'private') ? { appId, kind, target } as const : undefined
    const context = scope ? groupAgent.context(scope) : []
    if (url.pathname === '/api/trajectory/image') {
      const index = Number(url.searchParams.get('index') ?? -1)
      const id = url.searchParams.get('id') ?? ''
      const entry = Number.isSafeInteger(index) && index >= 0 ? context[index] : undefined
      const image = entry && /^[a-f0-9]{64}$/.test(id) && contextImage(entry, id)
      if (!image) return json(response, 404, { error: '当前上下文中找不到这张图片。' })
      response.writeHead(200, { 'Content-Type': image.type, 'Content-Length': image.data.length })
      return response.end(image.data)
    }
    if (url.pathname === '/api/trajectory') {
      const view = url.searchParams.get('view') ?? 'messages'
      const before = Number(url.searchParams.get('before') ?? context.length)
      if (!Number.isSafeInteger(before) || before < 0 || (view !== 'messages' && view !== 'tools' && view !== 'raw')) {
        return json(response, 400, { error: '上下文分页参数无效。' })
      }
      return json(response, 200, contextPage(context, view, before))
    }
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
  json(response, 404, { error: '页面不存在' })
}
