import { beijingTime } from '../../shared/beijingTime.js'
import { defaultPrompts } from '../../shared/defaultPrompts.js'
import { runtimePrompt } from '../custom-agent/runtimePrompt.js'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { DshIntegration, DshWorkspace } from '../mcps/dsh/DshIntegration.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { QQApi, QQApiError, QQEvents, QQGateway, QQMessages, QQWebhook, QQWebhookError } from '../qqbot-sdk/index.js'
import type { ReceivedMessage } from '../qqbot-sdk/index.js'
import type { GatewayStatus } from '../qqbot-sdk/QQGateway.js'
import type { Credentials } from '../qqbot-sdk/model/Credentials.js'
import type { CurrentUser } from '../qqbot-sdk/model/CurrentUser.js'
import type { EventMode, ManagementStatus } from '../../shared/ManagementStatus.js'
import type { LiveMessage } from '../../shared/LiveMessage.js'
import { imageUrl } from '../../shared/imageUrl.js'
import type { BotConfig as AccountConfig } from '../config/BotConfig.js'
import type { AIConfig, AISettings } from '../custom-agent/AIConfig.js'
import type { BotConfig, BotEntry } from '../custom-agent/BotConfig.js'
import { generateReply } from '../custom-agent/generateReply.js'
import { workspacePrompt } from './workspacePrompt.js'
import type { ConversationRun } from '../custom-agent/ConversationRun.js'
import type { ChatEntry, GroupAgent } from '../custom-agent/GroupAgent.js'
import { AgentTrajectory } from '../custom-agent/AgentTrajectory.js'
import { contextReferences } from '../custom-agent/trajectoryContext.js'
import type { MessageStore } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import { ConversationPermission } from '../mcps/qqbot-mcp-bridge/ConversationPermission.js'
import { QQBridge } from '../mcps/qqbot-mcp-bridge/QQBridge.js'
import type { ScheduledMessages } from '../mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import type { MCPConfig } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'
import { MCPRuntime } from '../mcps/qqbot-mcp-bridge/MCPRuntime.js'
import type { LiveUpdates } from '../http/LiveUpdates.js'
import { modelGroupMentions, modelMentionText } from '../storage/historyMessage.js'
import { header, json, rawBody } from '../http/http.js'
import { matchesMessageTrigger } from '../../shared/MessageTrigger.js'
import { messageMentionsBot } from './messageMention.js'
import { WorkspaceIntegration } from '../mcps/workspace/WorkspaceIntegration.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'

interface Dependencies {
  dsh: DshIntegration
  accountConfig: AccountConfig
  aiConfig: AIConfig
  botConfig: BotConfig
  groupAgent: GroupAgent
  mcpConfig: MCPConfig
  schedules: ScheduledMessages
  skillLibrary: SkillLibrary
  store: MessageStore
  updates: LiveUpdates
  mode: EventMode
}

export function createBot({ dsh, accountConfig, aiConfig, botConfig, groupAgent, mcpConfig, schedules, skillLibrary, store, updates, mode }: Dependencies) {
  const environmentAppId = process.env.CIRCLE_QQ_AppID?.trim()
  const environmentSecret = process.env.CIRCLE_QQ_AppSecret?.trim()
  let credentials: Credentials | undefined = accountConfig.active ?? (!accountConfig.hasConfiguration && environmentAppId && environmentSecret
    ? { appId: environmentAppId, clientSecret: environmentSecret }
    : undefined)
  let api = credentials ? new QQApi(credentials) : undefined
  const messages: Record<ReceivedMessage['kind'], LiveMessage[]> = { group: credentials ? store.recent(credentials.appId, 'group') : [], private: credentials ? store.recent(credentials.appId, 'private') : [] }
  const workspace = new WorkspaceIntegration(mcpConfig)
  function recordMessage(received: ReceivedMessage) {
    if (!credentials) return
    const { kind, targetOpenId, senderOpenId, message } = received
    const images: LiveMessage['images'] = []
    const urls = new Set<string>()
    for (const attachment of Array.isArray(message.attachments) ? message.attachments : []) {
      if (typeof attachment?.content_type !== 'string' || !attachment.content_type.startsWith('image/')) continue
      if (typeof attachment.url !== 'string' || urls.has(attachment.url)) continue
      try {
        const raw = attachment.url
        const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw)
        if (url.protocol !== 'https:' || url.username || url.password) continue
        urls.add(raw)
        images.push({ url: url.href, label: typeof attachment.filename === 'string' ? attachment.filename : '图片' })
      } catch {
        continue
      }
    }
    const entry: LiveMessage = {
      id: message.id,
      conversation: targetOpenId,
      sender: senderOpenId,
      nickname: (kind === 'group' ? message.author.member_nickname : undefined) || message.author.username || '未提供昵称',
      avatar: imageUrl(message.author.avatar),
      text: typeof message.content === 'string' ? message.content : '',
      timestamp: typeof message.timestamp === 'string' ? message.timestamp : '',
      images,
    }
    const raw = received.kind === 'group' && received.mentionsBot ? { ...message, mentionsBot: true } : message
    const saved = store.save({ appId: credentials.appId, kind, target: targetOpenId }, entry, 'received', raw)
    if (saved.inserted) appendMessage(kind, { ...entry, timestamp: saved.timestamp })
    return saved
  }
  function appendMessage(kind: ReceivedMessage['kind'], message: LiveMessage) {
    const entries = messages[kind]
    const index = entries.findIndex(entry => entry.id === message.id && entry.conversation === message.conversation)
    if (index >= 0) entries[index] = message
    else entries.push(message)
    if (entries.length > 100) entries.shift()
    if (credentials) updates.publish({ appId: credentials.appId, kind, target: message.conversation }, 'messages')
  }

  function modelPrompts(scope: ConversationScope, selected: BotEntry, skills?: string) {
    const memories = store.data.modelMemories(scope)
    return {
      prompt: selected.prompt.trim() ? selected.prompt : defaultPrompts[scope.kind],
      instructions: runtimePrompt(scope.kind, skills, selected.tools),
      memory: memories.length ? JSON.stringify({ event: 'global_memory', memories }) : undefined,
    }
  }

  async function runReply(bridge: QQBridge, model: AISettings, selected: BotEntry, ready: Promise<DshWorkspace | undefined>, history: ChatEntry[], count: number, run: ConversationRun) {
    const { scope, messageRef, signal } = bridge.permission
    const trajectory = new AgentTrajectory(store.trajectory, messageRef, contextReferences(history), () => updates.publish(scope, 'trajectory'))
    const skills = await workspacePrompt(ready, skillLibrary, selected)
    const runtime = new MCPRuntime(mcpConfig.entries, bridge, key => selected.tools.includes(key), model.multimodal, mcpConfig.deepSeekSettings(), dsh, mcpConfig.imageSettings(), run.tasks)
    try {
      await generateReply(model, history, signal, {
        ...modelPrompts(scope, selected, skills), tools: () => runtime.tools(signal), trajectory, newInputCount: count, run,
      })
      bridge.permission.check()
    } catch (error) {
      trajectory.failure(error, signal)
      throw error
    } finally {
      run.cleanup(() => runtime.close())
    }
  }

  function handleMessage(received: ReceivedMessage) {
    const saved = recordMessage(received)
    if (!saved?.inserted || received.senderOpenId === latestAccount?.id) return
    const originalText = typeof received.message.content === 'string' ? received.message.content.trim() : ''
    const commandText = originalText.replace(/<@!?[\w-]+>|<qqbot-at-user\s+id="[\w-]+"\s*\/>|<qqbot-at-everyone\s*\/>|[\u200B-\u200D\uFEFF]/g, ' ').trim()
    const activeApi = api
    const activeGeneration = generation
    const botId = latestAccount?.id ?? accountConfig.active?.account.id
    const appId = credentials!.appId
    const scope = { appId, kind: received.kind, target: received.targetOpenId }
    const ready = dsh.ensure(scope).catch(error => {
      groupAgent.error = error instanceof Error ? error.message : 'DSH workspace creation failed.'
      return undefined
    })
    const mentionsBot = messageMentionsBot(received, botId)
    if (!activeApi) return
    const createBridge = (signal: AbortSignal) => {
      const permission = new ConversationPermission(scope, activeApi, received.message.id, saved.ref, received.senderOpenId, signal, () => activeGeneration === generation && activeApi === api)
      return new QQBridge(permission, store, { id: botId ?? '', name: latestAccount?.username ?? 'AI', avatar: latestAccount?.avatar }, message => appendMessage(received.kind, message), schedules, false, workspace)
    }
    const matchedCommand = commandText.match(/^\/(new|compile|compact|stop)$/)?.[1]
    const commandName = (matchedCommand === 'compile' ? 'compact' : matchedCommand) as 'new' | 'compact' | 'stop' | undefined
    const selectedBot = () => botConfig.resolve(received.kind, received.targetOpenId)
    if (commandName && (received.kind !== 'group' || mentionsBot) && botConfig.commandEnabled(commandName, selectedBot())) {
      if (commandName === 'stop') {
        groupAgent.cancel(scope, false)
        store.excludeFromContext(saved.ref)
        void groupAgent.command(scope, async (history, signal) => {
          const bridge = createBridge(signal)
          let failure: unknown
          try { await dsh.cancel(scope) } catch (error) { failure = error }
          await bridge.send({ text: failure ? '已停止当前模型请求和工具调用；DSH 中断失败，请检查服务状态。' : '已停止当前任务，保留对话上下文。' })
          for (const sent of bridge.sent) store.excludeFromContext(sent.ref)
          return history
        })
        return
      }
      const clearsContext = commandName === 'new'
      void groupAgent.command(scope, async (history, signal) => {
        const bridge = createBridge(signal)
        if (commandName === 'new') {
          store.resetContext(scope, saved.ref)
          await dsh.cancel(scope)
          await bridge.send({ text: '已开启新对话。' }).catch(() => { if (!signal.aborted) groupAgent.error = '新对话已开启，确认消息发送失败。' })
          for (const sent of bridge.sent) store.excludeFromContext(sent.ref)
          return []
        }
        const trajectory = new AgentTrajectory(store.trajectory, saved.ref, [], () => updates.publish(scope, 'trajectory'))
        trajectory.command(originalText)
        const model = selectedBot()?.modelId ? aiConfig.get(selectedBot()!.modelId!) : undefined
        if (!history.length || !model) {
          await bridge.send({ text: history.length ? '请先配置模型。' : '当前没有需要压缩的对话。' })
          return history
        }
        let summary: string
        try {
          const transcript = history.filter(entry => !entry.contextPrompt).map(entry => ({
            ...(entry.message ?? { role: entry.role, text: entry.text }),
            timestamp: beijingTime(entry.message?.timestamp ?? entry.timestamp),
          }))
          const input: typeof history = model.multimodal ? history : [{ role: 'user', text: JSON.stringify(transcript), timestamp: Date.now() }]
          summary = await generateReply(model, input, signal, {
            prompt: '概括这段对话，保留用户偏好、已有结论、待办事项与后续需要的消息引用。只返回摘要。', trajectory,
          })
          if (!summary.trim() || summary === '[[NO_REPLY]]') throw new Error('摘要为空。')
          signal.throwIfAborted()
          groupAgent.archive(scope, 'compact')
        } catch (error) {
          trajectory.failure(error, signal)
          if (!signal.aborted) await bridge.send({ text: '压缩对话失败，已保留原上下文。' })
          throw error
        }
        await bridge.send({ text: '已压缩当前对话。' }).catch(() => { if (!signal.aborted) groupAgent.error = '对话已压缩，确认消息发送失败。' })
        return [{ role: 'user', text: `此前对话摘要：\n${summary}`, timestamp: Date.now() }]
      }, clearsContext).catch(error => {
        groupAgent.error = error instanceof Error ? error.message : String(error)
        const bridge = createBridge(new AbortController().signal)
        return bridge.send({ text: '开启新对话失败，请检查模型历史存储。' }).catch(() => {})
      })
      return
    }
    const selected = selectedBot()
    if (selected && !matchesMessageTrigger(selected.trigger, originalText, mentionsBot)) {
      store.excludeFromContext(saved.ref)
      return
    }
    const activeModel = selected?.modelId ? aiConfig.get(selected.modelId) : undefined
    if (!selected || !activeModel) return
    const current = store.find(scope, saved.ref)
    const quote = store.modelQuote(scope, current, botId)
    const inputText = originalText || (received.message.attachments?.length ? '[附件消息]' : '')
    const modelText = modelMentionText(inputText, current, botId)
    if (!modelText && !quote) return
    const name = (received.kind === 'group' ? received.message.author.member_nickname : undefined) || received.message.author.username || '用户'
    const context = JSON.stringify({
      name, ref: saved.ref, time: current.timestamp,
      member_openid: received.kind === 'group' ? received.senderOpenId : undefined,
      text: modelText,
      mentions: received.kind === 'group' ? modelGroupMentions(current, botId) : undefined,
      quote,
    })
    void groupAgent.enqueue(scope, { text: context, ref: saved.ref, imageUrls: current.images.map(image => image.url) }, async (history, signal, newInputCount, run) => {
      const bridge = createBridge(signal)
      try {
        await runReply(bridge, activeModel, selected, ready, history, newInputCount, run)
      } catch (error) {
        if (!bridge.sent.length) throw error
        groupAgent.error = '部分消息发送成功，后续处理失败。'
      }
      return []
    })
  }

  let onEvent = QQEvents.receiver(handleMessage)

  let gateway: GatewayStatus = 'stopped'
  let webhook: ManagementStatus['webhook'] = 'disabled'
  let receiveWebhook: ReturnType<typeof QQWebhook.receiver> | undefined
  let generation = 0

  const savedAccount = accountConfig.active?.account
  let latestAccount: ManagementStatus['account'] = savedAccount ? { id: savedAccount.id, username: savedAccount.username, avatar: imageUrl(savedAccount.avatar) ?? '', bot: savedAccount.bot } : null
  let accountError: string | undefined
  let checkedAt = ''
  let refresh: Promise<void> | undefined

  dsh.start((scope, result) => enqueueEvent(scope, JSON.stringify({
    event: 'dsh_task_completed', ...result, time: beijingTime(),
  })))

  async function enqueueEvent(scope: ConversationScope, text: string, proactive = false) {
    if (scope.appId !== credentials?.appId || !api) throw new Error('The QQ account for this event is unavailable.')
    const activeApi = api
    const activeGeneration = generation
    const botId = latestAccount?.id
    const latest = store.query(scope, { direction: 'received', limit: 1 }, botId).messages.at(-1)
    if (!latest) throw new Error('The source conversation is unavailable.')
    const received = store.find(scope, latest.ref)
    const selected = botConfig.resolve(scope.kind, scope.target)
    const model = selected?.modelId ? aiConfig.get(selected.modelId) : undefined
    if (!selected || !model) throw new Error('No active model for this conversation.')
    let failure: unknown
    let succeeded = false
    await groupAgent.enqueue(scope, { text, ref: received.ref }, async (history, signal, count, run) => {
      const permission = new ConversationPermission(scope, activeApi, received.id, received.ref, received.sender, signal, () => activeGeneration === generation && activeApi === api)
      const bridge = new QQBridge(permission, store, { id: botId ?? '', name: latestAccount?.username ?? 'AI', avatar: latestAccount?.avatar }, message => appendMessage(scope.kind, message), schedules, proactive, workspace)
      try {
        await runReply(bridge, model, selected, dsh.ensure(scope), history, count, run)
        succeeded = true
        return []
      } catch (error) {
        failure = error
        throw error
      }
    }, 'system')
    if (failure) throw failure
    if (!succeeded || activeGeneration !== generation) throw new Error('Model event was interrupted.')
  }

  async function getStatus(force: boolean): Promise<ManagementStatus> {
    const age = Date.now() - Date.parse(checkedAt)
    if (refresh || !checkedAt || (force ? age > 1_000 : age > 60_000)) {
      refresh ??= checkAccount().finally(() => { refresh = undefined })
      await refresh
    }
    return { appId: credentials?.appId ?? null, mode, gateway, webhook, account: latestAccount, error: accountError, checkedAt }
  }

  async function checkAccount() {
    const requestGeneration = generation
    const requestApi = api
    let account: ManagementStatus['account'] = null
    let message: string | undefined
    try {
      if (!requestApi) return
      const { id, username, avatar, bot } = await QQMessages.getCurrentUser(requestApi)
      if (typeof id !== 'string' || !id || typeof username !== 'string') throw new Error('Invalid account response')
      account = { id, username, avatar: imageUrl(avatar) ?? '', bot }
    } catch (error) {
      if (!requestApi) message = '请添加 QQ 机器人，填写 AppID 和 AppSecret。'
      else if (error instanceof QQApiError) message = `QQ 平台拒绝了账号查询（${error.code ?? error.status}）。`
      else message = '暂时无法连接 QQ 平台，请稍后刷新。'
    }
    if (requestGeneration === generation) {
      latestAccount = account
      accountError = message
      checkedAt = beijingTime()
    }
  }

  function useBot(nextCredentials: Credentials, nextApi: QQApi, account: CurrentUser) {
    generation += 1
    groupAgent.reset()
    stopGateway?.()
    credentials = nextCredentials
    api = nextApi
    messages.group.length = 0
    messages.private.length = 0
    messages.group.push(...store.recent(nextCredentials.appId, 'group'))
    messages.private.push(...store.recent(nextCredentials.appId, 'private'))
    const activeGeneration = generation
    onEvent = QQEvents.receiver(message => {
      if (generation === activeGeneration) handleMessage(message)
    })
    latestAccount = { id: account.id, username: account.username, avatar: imageUrl(account.avatar) ?? '', bot: account.bot }
    accountError = undefined
    checkedAt = beijingTime()
    startEvents()
  }

  async function configureBot(value: unknown, response: ServerResponse) {
    if (credentials) return json(response, 409, { error: '仅支持一个 QQ 机器人，请先退出当前账号。' })
    if (!value || typeof value !== 'object' || !('appId' in value) || typeof value.appId !== 'string' || !/^\d{1,32}$/.test(value.appId.trim())) {
      return json(response, 400, { error: '请填写有效的 AppID。' })
    }
    const appId = value.appId.trim()
    if (!('clientSecret' in value) || typeof value.clientSecret !== 'string' || !value.clientSecret.trim() || value.clientSecret.length > 512) {
      return json(response, 400, { error: '请填写 AppSecret。' })
    }
    const clientSecret = value.clientSecret.trim()
    const nextCredentials = { appId, clientSecret }
    const nextApi = new QQApi(nextCredentials)
    let account: CurrentUser
    try {
      account = await QQMessages.getCurrentUser(nextApi)
      if (typeof account.id !== 'string' || !account.id || typeof account.username !== 'string') throw new Error('Invalid account')
    } catch (error) {
      const message = error instanceof QQApiError
        ? `QQ 平台认证失败（${error.code ?? error.status}），请检查 AppID 和 AppSecret。`
        : '暂时无法验证 QQ 机器人，请稍后重试。'
      return json(response, 422, { error: message })
    }
    try {
      await accountConfig.save({ ...nextCredentials, account })
      useBot(nextCredentials, nextApi, account)
    } catch {
      return json(response, 500, { error: '无法将机器人信息保存到 config，请检查目录写入权限。' })
    }
    return json(response, 200, { appId, username: account.username })
  }

  async function logout(response: ServerResponse) {
    await accountConfig.clear()
    generation += 1
    groupAgent.reset()
    stopGateway?.()
    stopGateway = undefined
    credentials = undefined
    api = undefined
    receiveWebhook = undefined
    gateway = 'stopped'
    webhook = 'disabled'
    latestAccount = null
    accountError = undefined
    checkedAt = beijingTime()
    messages.group.length = 0
    messages.private.length = 0
    json(response, 200, { loggedOut: true })
  }

  let stopGateway: (() => void) | undefined

  function startEvents() {
    receiveWebhook = credentials && (mode === 'webhook' || mode === 'both')
      ? QQWebhook.receiver(credentials.clientSecret, onEvent)
      : undefined
    webhook = receiveWebhook ? 'waiting' : 'disabled'
    gateway = 'stopped'
    const activeGeneration = generation
    if (api && (mode === 'websocket' || mode === 'both')) {
      stopGateway = QQGateway.connect(api, onEvent, status => {
        if (generation === activeGeneration) gateway = status
      })
    }
  }

  store.data.recoverInterrupted()
  schedules.recoverInterrupted()
  function dispatchTasks() {
    if (!api || !credentials) return
    for (let index = 0; index < 16; index++) {
      const task = store.data.claim(credentials.appId)
      if (!task) break
      const text = JSON.stringify({
        event: 'scheduled_task', taskId: task.id, at: task.at, repeat: task.repeat, time: beijingTime(), prompt: task.prompt,
      })
      void enqueueEvent(task.scope, text, true).then(
        () => store.data.finish(task.id),
        error => store.data.finish(task.id, error instanceof Error ? error.message : 'Task execution failed.'),
      ).catch(() => { groupAgent.error = '定时任务执行结果保存失败。' })
    }
  }
  const taskTimer = setInterval(() => {
    try { dispatchTasks() } catch { groupAgent.error = '定时任务读取失败。' }
  }, 1000)
  taskTimer.unref()

  function notifyDelivery(job: NonNullable<ReturnType<ScheduledMessages['claim']>>, sent: QQBridge['sent'][number]) {
    const { scope } = job
    const text = JSON.stringify({
      event: 'scheduled_message_sent', scheduleRef: job.ref, ref: sent.ref, status: 'sent',
      at: job.at, repeat: job.repeat, time: sent.timestamp, type: job.content.type, text: sent.text,
    })
    return groupAgent.enqueue(scope, { text, ref: sent.ref }, async (history, signal, count, run) => {
      const selected = botConfig.resolve(scope.kind, scope.target)
      const model = selected?.modelId ? aiConfig.get(selected.modelId) : undefined
      if (!selected || !model) return []
      const trajectory = new AgentTrajectory(store.trajectory, sent.ref, contextReferences(history), () => updates.publish(scope, 'trajectory'))
      try {
        await generateReply(model, history, signal, {
          ...modelPrompts(scope, selected), trajectory, newInputCount: count, run,
        })
      } catch (error) {
        trajectory.failure(error, signal)
        throw error
      }
      return []
    }, 'system')
  }

  const scheduleController = new AbortController()
  let dispatching = false
  const scheduleTimer = setInterval(() => {
    if (dispatching || scheduleController.signal.aborted || !api || !credentials) return
    const currentApi = api
    const currentApp = credentials.appId
    const currentGeneration = generation
    dispatching = true
    void (async () => {
      while (!scheduleController.signal.aborted && currentGeneration === generation) {
        const job = schedules.claim(currentApp)
        if (!job) break
        const permission = new ConversationPermission(job.scope, currentApi, '', '', '', scheduleController.signal, () => currentGeneration === generation)
        const bridge = new QQBridge(permission, store, { id: latestAccount?.id ?? '', name: latestAccount?.username ?? 'Circle Bot', avatar: latestAccount?.avatar }, message => appendMessage(job.scope.kind, message), undefined, true, workspace)
        try {
          await bridge.sendScheduled(job.content)
        } catch (error) {
          const detail = error instanceof QQApiError ? `QQ ${error.code ?? error.status}` : 'Delivery failed'
          schedules.finish(job.ref, 'failed', detail)
          console.error(`定时消息 ${job.ref} ${detail}`)
          continue
        }
        schedules.finish(job.ref, 'sent')
        void notifyDelivery(job, bridge.sent[0])
      }
    })().catch(() => console.error('定时消息队列执行失败。')).finally(() => { dispatching = false })
  }, 1000)
  scheduleTimer.unref()

  async function handleWebhook(request: IncomingMessage, response: ServerResponse) {
    if (receiveWebhook) {
        let body: Buffer
        try {
          body = await rawBody(request)
        } catch {
          return json(response, 413, { error: '无法读取回调内容' })
        }
        try {
          const reply = receiveWebhook(body, header(request, 'x-signature-ed25519'), header(request, 'x-signature-timestamp'))
          if ('op' in reply) webhook = 'receiving'
          else if (webhook === 'waiting') webhook = 'verified'
          return json(response, 200, reply)
        } catch (error) {
          if (error instanceof QQWebhookError) return json(response, error.status, { error: error.message })
          throw error
        }
      }
  }

  function stop() {
    dsh.stop()
    clearInterval(taskTimer)
    clearInterval(scheduleTimer)
    scheduleController.abort()
    groupAgent.reset()
    stopGateway?.()
  }

  return { appId: () => credentials?.appId, accountAvatar: () => latestAccount?.avatar, messages, getStatus, configure: configureBot, logout, startEvents, stop, webhookEnabled: () => !!receiveWebhook, handleWebhook }
}

