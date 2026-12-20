import { scheduleSchema } from '../mcps/qqbot-mcp-bridge/tools.js'
import { repeatSchema } from '../storage/schedule.js'
import { fetchModels } from '../custom-agent/fetchModels.js'
import { generateImage, parseImageSettings } from '../mcps/image/tools.js'
import { z } from 'zod'
import { maxMemories, maxMemoryLength } from '../../shared/conversationData.js'
import { generateReply } from '../custom-agent/generateReply.js'
import { connectRemote, listTools } from '../mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { maxSkillBytes, SkillFormatError } from '../storage/skillArchive.js'
import { header, json, rawBody } from './http.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ManagementServices } from './management.js'

type Serialize = <T>(action: () => Promise<T>) => Promise<T>

const conversationScope = z.strictObject({
  appId: z.string().min(1), kind: z.enum(['group', 'private']), target: z.string().min(1),
})
const deliveryVersion = conversationScope.extend({ ref: z.string().min(1), version: z.int().nonnegative() })
const saveDelivery = z.union([conversationScope.extend(scheduleSchema.shape), deliveryVersion.extend(scheduleSchema.shape)])
const deleteDelivery = deliveryVersion.extend({ status: z.enum(['pending', 'cancelled', 'sent', 'failed']) })
const memoryContent = z.string().trim().min(1).max(maxMemoryLength)
const memoryVersion = conversationScope.extend({ id: z.uuid(), updatedAt: z.int().nonnegative() })
const saveMemory = z.union([
  conversationScope.extend({ content: memoryContent }),
  memoryVersion.extend({ content: memoryContent }),
])
const saveTask = conversationScope.extend({
  id: z.uuid().optional(), prompt: z.string().trim().min(1).max(4000), at: z.iso.datetime({ offset: true }),
  repeat: repeatSchema, version: z.int().nonnegative().optional(),
})
const deleteTask = conversationScope.extend({ id: z.uuid(), status: z.enum(['pending', 'completed', 'failed']), version: z.int().nonnegative().optional() })

export async function configurationRoutes(request: IncomingMessage, response: ServerResponse, url: URL, services: ManagementServices, serialize: Serialize) {
  const { aiConfig, botRuntimeConfig, bot, directory, mcpConfig, skillLibrary } = services
  if (url.pathname === '/api/memories' || url.pathname === '/api/memories/delete') return serialize(async () => {
    if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交记忆。' })
    const schema = url.pathname === '/api/memories/delete' ? memoryVersion : saveMemory
    let body: unknown
    try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: '记忆格式错误。' }) }
    const result = schema.safeParse(body)
    if (!result.success) return json(response, 400, { error: `请选择会话并填写 1 至 ${maxMemoryLength} 字的记忆。` })
    const memory = result.data
    const { appId, kind, target } = memory
    if (appId !== bot.appId()) return json(response, 409, { error: '机器人已切换，请刷新列表。' })
    if (!directory.has(appId, kind, target)) return json(response, 404, { error: '当前机器人找不到该会话。' })
    const scope = { appId, kind, target }
    const { data } = services.store
    try {
      if (!('id' in memory)) return json(response, 200, data.addMemory(scope, memory.content))
      if ('content' in memory) return json(response, 200, data.updateMemory(scope, memory.id, memory.content, memory.updatedAt))
      return json(response, 200, data.deleteMemory(scope, memory.id, memory.updatedAt))
    } catch (error) {
      if (!(error instanceof Error) || 'code' in error) throw error
      const message = 'id' in memory ? '记忆已更新或删除，请刷新列表后重试。' : `每个会话最多保存 ${maxMemories} 条记忆，请先合并或删除已有记忆。`
      return json(response, 409, { error: message })
    }
  })
  if (url.pathname === '/api/scheduled-messages' || url.pathname === '/api/scheduled-messages/delete') return serialize(async () => {
    if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交定时消息。' })
    const schema = url.pathname.endsWith('/delete') ? deleteDelivery : saveDelivery
    let body: unknown
    try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: '定时消息格式错误。' }) }
    const result = schema.safeParse(body)
    if (!result.success) return json(response, 400, { error: '请检查会话、发送时间和消息内容。' })
    const delivery = result.data
    const { appId, kind, target } = delivery
    if (appId !== bot.appId()) return json(response, 409, { error: '机器人已切换，请刷新列表。' })
    if (!('ref' in delivery) && !directory.has(appId, kind, target)) return json(response, 404, { error: '当前机器人找不到该会话。' })
    const scope = { appId, kind, target }
    try {
      if ('status' in delivery) return json(response, 200, services.schedules.delete(scope, delivery))
      if (Date.parse(delivery.send_at) <= Date.now()) return json(response, 400, { error: '请选择未来的发送时间。' })
      return json(response, 200, 'ref' in delivery ? services.schedules.update(scope, delivery) : services.schedules.create(scope, delivery))
    } catch (error) {
      if (!(error instanceof Error) || 'code' in error) throw error
      return json(response, 409, { error: '定时消息已变更或不存在，请刷新列表后重试。' })
    }
  })
  if (url.pathname === '/api/model-tasks' || url.pathname === '/api/model-tasks/delete') return serialize(async () => {
    if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交任务。' })
    const schema = url.pathname === '/api/model-tasks/delete' ? deleteTask : saveTask
    let body: unknown
    try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: '任务格式错误。' }) }
    const task = schema.safeParse(body)
    if (!task.success) return json(response, 400, { error: '请检查会话、执行时间和任务内容。' })
    const { appId, kind, target, id } = task.data
    if (appId !== bot.appId()) return json(response, 409, { error: '机器人已切换，请刷新列表。' })
    const scope = { appId, kind, target }
    if (!id && !directory.has(appId, kind, target)) {
      return json(response, 404, { error: '当前机器人找不到该会话。' })
    }
    try {
      if ('status' in task.data) return json(response, 200, services.store.data.deleteTask(scope, task.data.id, task.data.status, task.data.version))
      if (Date.parse(task.data.at) <= Date.now()) return json(response, 400, { error: '请选择未来的执行时间。' })
      return json(response, 200, services.store.data.saveTask(scope, task.data.prompt, task.data.at, id, task.data))
    } catch {
      return json(response, 409, { error: '任务已变更或不存在，请刷新列表后重试。' })
    }
  })
  if (url.pathname === '/api/skills' || url.pathname === '/api/skills/delete') return serialize(async () => {
    try {
      const body = JSON.parse((await rawBody(request, Math.ceil(maxSkillBytes / 3) * 4 + 4096)).toString('utf8'))
      if (url.pathname === '/api/skills') return json(response, 200, await skillLibrary.save(body))
      if (botRuntimeConfig.entries.some(entry => entry.skills.includes(body?.id))) return json(response, 409, { error: '请先在会话配置中取消挂载该 Skill。' })
      await skillLibrary.remove(body?.id)
      return json(response, 200, { deleted: true })
    } catch (error) {
      if (error instanceof Error && error.message === 'Callback exceeds size limit') return json(response, 413, { error: 'Skill 文件不能超过 10 MB。' })
      return json(response, 400, { error: error instanceof SkillFormatError ? error.message : 'Skill 保存或删除失败，请检查名称与文件。' })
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
  if (url.pathname === '/api/mcp/image/test') {
    const controller = new AbortController()
    response.once('close', () => controller.abort())
    try {
      const { settings, prompt } = JSON.parse((await rawBody(request)).toString('utf8'))
      const input = z.string().trim().min(1).max(32000).safeParse(prompt)
      if (!input.success) return json(response, 400, { error: '请填写测试提示词。' })
      const config = parseImageSettings(settings, mcpConfig.imageSettings())
      const image = await generateImage(config, input.data, controller.signal)
      return json(response, 200, { preview: `data:${image.type};base64,${image.data.toString('base64')}` })
    } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : '测试生图失败。' }) }
  }
  if (url.pathname === '/api/mcp/image') return serialize(async () => {
    try {
      await mcpConfig.saveImage(JSON.parse((await rawBody(request)).toString('utf8')))
      return json(response, 200, mcpConfig.publicImageSettings())
    } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : '生图设置保存失败。' }) }
  })
  if (url.pathname === '/api/mcp/deepseek') return serialize(async () => {
    try {
      const body = JSON.parse((await rawBody(request)).toString('utf8'))
      await mcpConfig.saveDeepSeek(body)
      return json(response, 200, mcpConfig.publicDeepSeekSettings())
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
  if (url.pathname === '/api/bots') {
    if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页提交机器人配置。' })
    let body: unknown
    try { body = JSON.parse((await rawBody(request)).toString('utf8')) }
    catch { return json(response, 400, { error: '机器人配置格式错误。' }) }
    return serialize(() => bot.configure(body, response))
  }
  if (url.pathname === '/api/ai' || url.pathname === '/api/ai/edit' || url.pathname === '/api/ai/delete') return serialize(async () => {
    const deleting = url.pathname === '/api/ai/delete'
    let body: unknown
    try { body = JSON.parse((await rawBody(request)).toString('utf8')) } catch { return json(response, 400, { error: 'AI 配置格式错误。' }) }
    if (deleting) {
      const id = (body as { id?: unknown }).id
      if (typeof id !== 'string' || !aiConfig.get(id)) return json(response, 404, { error: '模型不存在。' })
      if (botRuntimeConfig.entries.some(entry => entry.modelId === id)) return json(response, 409, { error: '该模型正在被会话配置使用。' })
      await aiConfig.remove(id)
    } else {
      let saved
      try { saved = await aiConfig.saveOne(body) } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'AI 配置格式错误。' }) }
      return json(response, 200, { entry: aiConfig.publicSettings().find(entry => entry.id === saved.id), entries: aiConfig.publicSettings() })
    }
    return json(response, 200, { entries: aiConfig.publicSettings() })
  })
  if (url.pathname === '/api/bot-config') return serialize(async () => {
    try {
      await botRuntimeConfig.save(JSON.parse((await rawBody(request)).toString('utf8')), aiConfig, await skillLibrary.ids())
      return json(response, 200, { entries: botRuntimeConfig.entries })
    } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : '会话配置保存失败。' }) }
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
  json(response, 404, { error: '页面不存在' })
}
