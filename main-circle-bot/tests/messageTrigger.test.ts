import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { defaultMessageTrigger, matchesMessageTrigger, messageTriggerError } from '../shared/MessageTrigger.js'
import { messageMentionsBot } from '../server/services/messageMention.js'
import { BotConfig } from '../server/custom-agent/BotConfig.js'
import { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import { QQEvents } from '../server/qqbot-sdk/QQEvents.js'
import type { ReceivedMessage } from '../server/qqbot-sdk/model/ReceivedMessage.js'
import { createBot } from '../server/services/bot.js'

function received(content: string, kind: 'group' | 'private' = 'group'): ReceivedMessage {
  const base = { id: crypto.randomUUID(), content, timestamp: new Date().toISOString() }
  return kind === 'group'
    ? { kind, targetOpenId: 'group', senderOpenId: 'user', mentionsBot: false, message: { ...base, group_openid: 'group', author: { member_openid: 'user' } } }
    : { kind, targetOpenId: 'user', senderOpenId: 'user', message: { ...base, author: { user_openid: 'user' } } }
}

test('触发模式匹配消息正文并校验输入', () => {
  assert.equal(matchesMessageTrigger(defaultMessageTrigger(), '', false), true)
  const keyword = { mode: 'keyword' as const, keywords: ' 你好 ; ;帮助; ', pattern: '' }
  assert.equal(matchesMessageTrigger(keyword, '请帮助我', false), true)
  assert.equal(matchesMessageTrigger(keyword, '普通消息', true), false)
  assert.equal(matchesMessageTrigger({ ...keyword, keywords: 'Bot' }, 'bot', false), false)
  assert.ok(messageTriggerError({ ...keyword, keywords: '; ;' }))
  const regex = { mode: 'regex' as const, keywords: '', pattern: '^(你好|帮助)\\d+$' }
  assert.equal(matchesMessageTrigger(regex, '你好123', false), true)
  assert.equal(matchesMessageTrigger(regex, '请你好123', true), false)
  assert.ok(messageTriggerError({ ...regex, pattern: '[' }))
  assert.ok(messageTriggerError({ ...regex, pattern: ' ' }))
  assert.equal(matchesMessageTrigger({ ...regex, pattern: '[' }, '消息', false), false)
})

test('识别消息任意位置的机器人提及与 QQ @ 事件', () => {
  for (const kind of ['group', 'private'] as const) {
    for (const text of ['<@bot> 你好', '你好 <@!bot>', '你好 <qqbot-at-user id="bot" />', '开头 <@bot> 结尾']) {
      assert.equal(messageMentionsBot(received(text, kind), 'bot'), true)
    }
    assert.equal(messageMentionsBot(received('<@other>', kind), 'bot'), false)
    assert.equal(messageMentionsBot(received('你好 @bot', kind), 'bot'), false)
  }
  const event = received('QQ 已去除正文中的 @')
  if (event.kind !== 'group') throw new Error('群聊测试数据错误')
  event.mentionsBot = true
  assert.equal(messageMentionsBot(event), true)
  event.mentionsBot = false
  event.message.mentions = [{ is_you: true, scope: 'single' }]
  assert.equal(messageMentionsBot(event), true)
  event.message.mentions = [{ is_you: true, scope: 'all' }]
  assert.equal(messageMentionsBot(event, 'bot'), false)
  const mention = { ...defaultMessageTrigger(), mode: 'mention' as const }
  assert.equal(matchesMessageTrigger(mention, '你好', false), false)
  assert.equal(matchesMessageTrigger(mention, '你好', true), true)
})

test('会话配置保存、重新加载和服务端正则校验', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-trigger-config-'))
  try {
    const config = new BotConfig(directory)
    assert.equal(config.file, join(directory, 'config', 'bots.json'))
    assert.notEqual(config.file, new BotConfig().file)
    const entries = ['group', 'private'].map(kind => ({
      id: kind, name: kind, builtin: true, kind, enabled: false, groups: [], people: [],
      prompt: '', modelId: null, tools: [], commands: [], trigger: defaultMessageTrigger(),
    }))
    entries[0].trigger = { mode: 'regex', keywords: '', pattern: '^帮助' }
    await config.save({ version: 1, entries })
    const providers = join(directory, 'providers')
    const loaded = new BotConfig(directory, providers)
    await loaded.load({} as never)
    assert.deepEqual(loaded.entries[0].trigger, entries[0].trigger)
    const assignments = async () => JSON.parse(await readFile(join(providers, 'bots.json'), 'utf8')).entries
    assert.deepEqual((await assignments())[0], { id: 'group', enabled: false, builtin: true, modelId: null, groups: [], people: [] })
    await loaded.save({ version: 1, entries: [{ ...entries[0], enabled: true, modelId: 'demo' }, entries[1]] })
    assert.equal((await assignments())[0].modelId, 'demo')
    await assert.rejects(config.save({ version: 1, entries: entries.map(entry => ({ ...entry, trigger: { mode: 'regex', keywords: '', pattern: '[' } })) }))
    assert.equal(config.entries[0].trigger.pattern, '^帮助')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('群聊和私聊未命中消息保留历史但不进入模型上下文', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-trigger-runtime-'))
  const store = new MessageStore(directory)
  const originalReceiver = QQEvents.receiver
  let handleMessage: (message: ReceivedMessage) => void = () => { throw new Error('未初始化接收器') }
  QQEvents.receiver = handler => { handleMessage = handler; return () => {} }
  const selected = { id: 'test', modelId: 'model', trigger: { mode: 'keyword', keywords: '帮助', pattern: '' }, commands: [] }
  const enqueued: unknown[] = []
  const workspaces: unknown[] = []
  const dependencies = {
    accountConfig: { active: { appId: '123', clientSecret: 'test', account: { id: 'bot' } } },
    aiConfig: { get: () => ({}) }, botConfig: { resolve: () => selected, commandEnabled: () => false },
    groupAgent: { enqueue: (...args: unknown[]) => { enqueued.push(args); return Promise.resolve() }, reset: () => {} },
    dsh: { ensure: async (scope: unknown) => { workspaces.push(scope); return undefined }, start: () => {}, stop: () => {} },
    mcpConfig: {}, schedules: { recoverInterrupted() {} }, store, updates: { publish: () => {} }, mode: 'off',
  } as unknown as Parameters<typeof createBot>[0]
  const bot = createBot(dependencies)
  QQEvents.receiver = originalReceiver
  try {
    for (const kind of ['group', 'private'] as const) {
      handleMessage(received('普通消息', kind))
      const incoming = received('请帮助我', kind)
      incoming.message.timestamp = '2026-12-31T16:00:01Z'
      handleMessage(incoming)
      const scope = { appId: '123', kind, target: kind === 'group' ? 'group' : 'user' }
      assert.equal(store.history(scope).messages.length, 2)
      const context = store.query(scope, { contextOnly: true }).messages
      assert.equal(context.length, 1)
      assert.equal(context[0].text, '请帮助我')
      assert.equal(context[0].time, '2027-01-01T00:00:01+08:00')
      const [, entry] = enqueued.at(-1) as [unknown, { text: string }]
      assert.equal(JSON.parse(entry.text).time, context[0].time)
    }
    assert.equal(enqueued.length, 2)
    assert.equal(workspaces.length, 4)
    assert.deepEqual(workspaces[0], { appId: '123', kind: 'group', target: 'group' })
    assert.deepEqual(workspaces[2], { appId: '123', kind: 'private', target: 'user' })
    selected.trigger = { mode: 'mention', keywords: '', pattern: '' }
    const event = received('平台移除 @ 后的正文')
    if (event.kind === 'group') event.mentionsBot = true
    handleMessage(event)
    assert.equal(enqueued.length, 3)
    const robot = received('请帮助我')
    if (robot.kind !== 'group') throw new Error('群聊测试数据错误')
    robot.senderOpenId = 'D2B887E12FF11F27BCDB591E5A5453B9'
    robot.message.author.member_openid = 'D2B887E12FF11F27BCDB591E5A5453B9'
    robot.message.author.member_nickname = '某不知名水产'
    robot.message.author.bot = true
    selected.trigger = { mode: 'keyword', keywords: '帮助', pattern: '' }
    handleMessage(robot)
    assert.equal(enqueued.length, 4)
    const robotScope = { appId: '123', kind: 'group' as const, target: 'group' }
    const robotContext = store.query(robotScope, { contextOnly: true }).messages
    assert.equal(robotContext.at(-1)?.member_openid, 'D2B887E12FF11F27BCDB591E5A5453B9')
    assert.equal(robotContext.at(-1)?.name, '某不知名水产')
  } finally {
    bot.stop()
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})

