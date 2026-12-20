import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'
import { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { ScheduledMessages } from '../server/mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import { QQApi, QQApiError, QQEvents, type ReceivedMessage } from '../server/qqbot-sdk/index.js'
import { createBot } from '../server/services/bot.js'
import { defaultMessageTrigger } from '../shared/MessageTrigger.js'

test('定时消息发送后按会话通知模型，发送失败不通知，模型失败不重发', { timeout: 15000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-delivery-'))
  const store = new MessageStore(directory)
  const schedules = new ScheduledMessages(store)
  const contexts = new ModelContextStore(store.db, join(directory, 'history'))
  const groupAgent = new GroupAgent(undefined, contexts)
  const group = { appId: '123', kind: 'group' as const, target: 'chat' }
  const privateChat = { ...group, kind: 'private' as const }
  const otherBot = { ...group, appId: '456' }
  const send_at = '2099-12-31T16:00:00Z'
  const first = schedules.create(group, { send_at, message: { type: 'text', text: '喝水提醒' } })
  const image = schedules.create(group, { send_at, repeat: 'daily', message: { type: 'image', source: 'https://example.com/photo.png' } })
  const file = schedules.create(privateChat, { send_at, message: { type: 'file', source: 'data:text/plain;name=test.txt;base64,YWJj' } })
  const failed = schedules.create(group, { send_at, message: { type: 'text', text: '发送失败' } })
  schedules.create(otherBot, { send_at, message: { type: 'text', text: '另一个机器人' } })
  store.db.exec("UPDATE scheduled_messages SET at=1700000000000+rowid")
  store.data.addMemory(group, '回答简短')
  let sends = 0
  t.mock.method(QQApi.prototype, 'request', async (path: string, body: { markdown?: { content: string } }) => {
    if (path.endsWith('/files')) return { file_info: 'mock' }
    sends++
    if (body.markdown?.content === '发送失败') throw new QQApiError(403)
    return { id: `sent-${sends}`, timestamp: '2026-12-18T01:00:00Z' }
  })
  const requests: { messages: { role: string; content: string }[]; tools?: unknown[] }[] = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push(JSON.parse(Buffer.concat(chunks).toString()))
    if (requests.length === 2) {
      response.writeHead(400).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.end('data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"已记录"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const model = { protocol: 'openai-completions', baseUrl: `http://127.0.0.1:${address.port}/v1`, model: 'mock', apiKey: 'test', maxTokens: 1000, maxContext: 10000, reasoning: 'off', timeoutSeconds: 5 }
  let incoming!: (message: ReceivedMessage) => void
  t.mock.method(QQEvents, 'receiver', (handler: typeof incoming) => { incoming = handler })
  const selected = { prompt: '  角色设定  ', modelId: 'mock', tools: ['mcp:qq/qq_send'], skills: ['demo'], trigger: defaultMessageTrigger() }
  const bot = createBot({
    accountConfig: { active: { appId: group.appId, clientSecret: 'test', account: { id: 'bot' } } },
    aiConfig: { get: () => model },
    botConfig: { resolve: (kind: string) => kind === 'group' ? selected : undefined, commandEnabled: () => true },
    dsh: { start() {}, stop() {}, ensure: async () => ({ path: directory }) },
    skillLibrary: { mountWorkspace: async () => [{ name: 'demo', path: 'skills/demo/SKILL.md' }] },
    mcpConfig: new MCPConfig(), updates: { publish() {} }, mode: 'off',
    schedules, groupAgent, store,
  } as unknown as Parameters<typeof createBot>[0])
  t.after(async () => {
    bot.stop()
    server.closeAllConnections()
    server.close()
    store.close()
    await rm(directory, { recursive: true, force: true })
  })
  await t.waitFor(() => {
    assert.equal(sends, 4)
    assert.equal(groupAgent.isRunning(group), false)
  }, { timeout: 10000 })
  assert.equal(requests.length, 2)
  assert.equal(requests[0].tools?.length ?? 0, 0)
  const messages = requests[0].messages
  assert.deepEqual(messages.map(message => message.role), ['system', 'system', 'system', 'system'])
  assert.equal(messages[0].content, '  角色设定  ')
  assert.match(messages[1].content, /scheduled_message_sent/)
  assert.equal(JSON.parse(messages[2].content).memories[0].content, '回答简短')
  const receipt = JSON.parse(messages[3].content)
  assert.equal(receipt.scheduleRef, first.ref)
  assert.equal(receipt.time, '2026-12-18T09:00:00+08:00')
  assert.match(receipt.at, /\+08:00$/)
  assert.equal(receipt.text, '喝水提醒')
  assert.equal(store.find(group, receipt.ref).direction, 'sent')
  assert.equal(requests[1].messages[3].content, messages[3].content)
  assert.equal(requests[1].messages[4].content, '已记录')
  assert.equal(JSON.parse(requests[1].messages[5].content).scheduleRef, image.ref)
  assert.ok(groupAgent.error)
  const restored = new GroupAgent(undefined, contexts)
  const events = restored.context(group).filter(entry => entry.role === 'system' && !entry.contextPrompt).map(entry => JSON.parse(entry.text))
  assert.deepEqual(events.map(event => event.text), ['喝水提醒', '[Image] photo.png'])
  const [attachment] = restored.context(privateChat)
  assert.equal(JSON.parse(attachment.text).scheduleRef, file.ref)
  assert.equal(JSON.parse(attachment.text).text, '[File] test.txt')
  assert.deepEqual(restored.context(otherBot), [])
  assert.equal(schedules.records(otherBot)[0].status, 'pending')
  const statuses = new Map(schedules.records(group).map(job => [job.ref, job.status]))
  assert.equal(statuses.get(first.ref), 'sent')
  assert.equal(statuses.get(image.ref), 'pending')
  assert.ok(schedules.records(group).find(job => job.ref === image.ref)!.at > Date.now())
  assert.equal(statuses.get(failed.ref), 'failed')
  groupAgent.reset()
  incoming({
    kind: 'group', targetOpenId: group.target, senderOpenId: 'user', mentionsBot: true,
    message: { id: 'follow-up', group_openid: group.target, author: { member_openid: 'user' }, content: '刚刚发了什么？', timestamp: new Date().toISOString() },
  })
  await t.waitFor(() => assert.equal(groupAgent.isRunning(group), false))
  assert.equal(groupAgent.error, null)
  assert.equal(requests.length, 3)
  const followUp = requests[2].messages
  assert.equal(followUp[0].content, selected.prompt)
  assert.match(followUp[1].content, /skills\/demo\/SKILL.md/)
  assert.equal(requests[2].tools?.length, 1)
  assert.equal(followUp.filter(message => message.content === messages[3].content).length, 1)
  assert.equal(followUp.filter(message => message.content === requests[1].messages[5].content).length, 1)
  const question = JSON.parse(followUp.at(-1)!.content)
  assert.equal(question.text, '<@you> 刚刚发了什么？')
  assert.equal(question.hint, undefined)
  assert.equal(sends, 4)
  const prior = contexts.read(group)
  incoming({
    kind: 'group', targetOpenId: group.target, senderOpenId: 'user', mentionsBot: true,
    message: { id: 'compact', group_openid: group.target, author: { member_openid: 'user' }, content: '/compact', timestamp: new Date().toISOString() },
  })
  await t.waitFor(() => assert.equal(groupAgent.isRunning(group), false))
  const archives = join(directory, 'history')
  const [archive] = await readdir(archives)
  const snapshot = JSON.parse(await readFile(join(archives, archive), 'utf8'))
  assert.equal(snapshot.reason, 'compact')
  assert.deepEqual(snapshot.entries, prior)
  assert.deepEqual(contexts.read(group)?.map(item => item.text), ['此前对话摘要：\n已记录'])
  assert.equal(sends, 5)
})
