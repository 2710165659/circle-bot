import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { ConversationData } from '../server/storage/ConversationData.js'
import { callMemoryTool } from '../server/mcps/memory/tools.js'
import { callTaskTool } from '../server/mcps/tasks/tools.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'
import { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import { ConversationPermission } from '../server/mcps/qqbot-mcp-bridge/ConversationPermission.js'
import type { QQApi } from '../server/qqbot-sdk/QQApi.js'
import { ScheduledMessages } from '../server/mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import type { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import { addResultTime } from '../server/custom-agent/toolResult.js'

const group = { appId: '123', kind: 'group' as const, target: 'same' }
const otherScopes = [{ ...group, kind: 'private' as const }, { ...group, target: 'other' }, { ...group, appId: '456' }]

test('定时唤醒、QQ 定时发送和记忆按北京时间返回并保留原始时刻', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = new ConversationData(db)
  const schedules = new ScheduledMessages({ db } as MessageStore)
  const utc = '2099-12-31T16:30:00.123Z'
  const beijing = '2100-01-01T00:30:00.123+08:00'
  const due = Date.parse(utc)
  const created = store.saveTask(group, 'wake', utc)
  assert.equal(created.at, beijing)
  assert.equal(store.saveTask(group, 'edited', undefined, created.id).at, beijing)
  assert.equal(store.saveTask(group, undefined, '2099-12-31T11:30:00.123-05:00', created.id).at, beijing)
  assert.equal(store.claim(group.appId, due - 1), undefined)
  assert.equal(store.claim(group.appId, due)?.at, beijing)
  store.finish(created.id)
  const list = callTaskTool(store, group, 'task_list', {})
  assert.ok('tasks' in list)
  assert.equal(list.tasks[0].at, beijing)
  assert.match(list.tasks[0].finishedAt!, /\+08:00$/)
  assert.equal(Date.parse(list.tasks[0].finishedAt!), store.tasks(group)[0].finishedAt)
  const delivery = schedules.create(group, { send_at: utc, message: { type: 'text', text: 'hello' } })
  assert.equal(delivery.send_at, beijing)
  assert.equal(schedules.list(group, {}).tasks[0].send_at, beijing)
  store.addMemory(group, 'short replies')
  const memory = store.modelMemories(group)[0]
  assert.match(memory.updatedAt, /\+08:00$/)
  assert.equal(Date.parse(memory.updatedAt), store.memories(group)[0].updatedAt)
})

test('DSH 工具时间使用 UTC+8，保留消息正文和分页游标', () => {
  const text = '2026-12-31T16:00:00Z'
  const timestamp = Date.parse(text)
  const history = JSON.parse(addResultTime(JSON.stringify({ messages: [{ time: timestamp, text }] }), 'dsh_history'))
  assert.deepEqual(history.messages, [{ time: '2027-01-01T00:00:00+08:00', text }])
  assert.match(history.time, /\+08:00$/)
  const sessions = JSON.parse(addResultTime(JSON.stringify({ items: [{ createdAt: timestamp }], nextCursor: 'cursor' }), 'dsh_list_sessions'))
  assert.equal(sessions.items[0].createdAt, '2027-01-01T00:00:00+08:00')
  assert.equal(sessions.nextCursor, 'cursor')
})

test('a stale management draft cannot overwrite or delete a memory changed by the model', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = new ConversationData(db)
  const { id } = store.addMemory(group, 'initial')
  const [draft] = store.memories(group)
  callMemoryTool(store, group, 'memory_update', { id, content: 'new preference' })
  assert.throws(() => store.updateMemory(group, id, 'stale', draft.updatedAt))
  assert.throws(() => store.deleteMemory(group, id, draft.updatedAt))
  const [current] = store.memories(group)
  assert.equal(current.content, 'new preference')
  store.updateMemory(group, id, 'edited', current.updatedAt)
  store.deleteMemory(group, id, store.memories(group)[0].updatedAt)
  assert.deepEqual(store.memories(group), [])
})

test('memory changes and pending wake-ups stay within the server-assigned scope', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = new ConversationData(db)
  const memory = (name: string, args: object) => callMemoryTool(store, group, name, args)
  const task = (name: string, args: object) => callTaskTool(store, group, name, args)
  assert.throws(() => memory('task_list', {}), /Unknown memory tool/)
  assert.throws(() => task('memory_list', {}), /Unknown task tool/)
  assert.throws(() => memory('memory_add', { content: 'brief', source: otherScopes[0] }))
  memory('memory_add', { content: 'brief' })
  const [{ id }] = store.memories(group)
  memory('memory_update', { id, content: 'wait for a mention' })
  assert.equal(store.memories(group)[0].content, 'wait for a mention')
  const due = Date.now() + 60000
  task('task_create', { prompt: 'check', at: new Date(due).toISOString() })
  const taskId = store.tasks(group)[0].id
  for (const other of otherScopes) {
    assert.deepEqual(store.memories(other), [])
    assert.deepEqual(store.tasks(other), [])
    assert.throws(() => store.deleteMemory(other, id))
    assert.throws(() => store.saveTask(other, 'change', undefined, taskId))
    assert.throws(() => store.deleteTask(other, taskId))
  }
  task('task_update', { id: taskId, prompt: 'updated' })
  assert.equal(store.claim(group.appId, due - 1), undefined)
  assert.equal(store.claim('456', due), undefined)
  assert.equal(store.claim(group.appId, due)?.prompt, 'updated')
  assert.equal(store.claim(group.appId, due), undefined)
  assert.throws(() => task('task_delete', { id: taskId }))
  store.finish(taskId)
  assert.equal(store.tasks(group)[0].status, 'completed')
  memory('memory_delete', { id })
  assert.deepEqual(store.memories(group), [])
  task('task_create', { prompt: 'cancel', at: new Date(due).toISOString() })
  task('task_delete', { id: store.tasks(group)[0].id })
  assert.equal(store.tasks(group).length, 1)
  assert.throws(() => task('task_delete', { id: taskId }))
  assert.throws(() => store.deleteTask(group, taskId, 'failed'))
  assert.throws(() => store.deleteTask(otherScopes[0], taskId, 'completed'))
  store.deleteTask(group, taskId, 'completed')
  assert.deepEqual(store.tasks(group), [])
})

test('model context refreshes the base prompt, runtime rules and memory together', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const contexts = new ModelContextStore(db)
  for (const text of ['first', 'second']) {
    const agent = new GroupAgent(undefined, contexts)
    await agent.enqueue(group, { text }, async (_history, _signal, _count, run) => {
      run.prompt(['prompt', 'rules', 'memory'].map(name => ({ role: 'system', content: `${name} ${text}`, timestamp: 1 })), [])
      return []
    })
  }
  const restored = new GroupAgent(undefined, contexts)
  assert.deepEqual(restored.context(group).map(entry => entry.message?.content ?? entry.text), ['prompt second', 'rules second', 'memory second', 'first', 'second'])
})

test('全部会话的记忆和定时消息按机器人隔离，单会话保留群聊与私聊边界', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = new ConversationData(db)
  const schedules = new ScheduledMessages({ db } as MessageStore)
  const app = { appId: group.appId }
  const send_at = '2099-12-31T16:30:00Z'
  for (const scope of [group, ...otherScopes]) {
    store.addMemory(scope, scope.kind)
    const job = schedules.create(scope, { send_at, message: { type: 'file', source: 'report.txt' } })
    if (scope.kind === 'private') schedules.cancel(scope, job.ref)
  }
  assert.equal(store.memories(app).length, 3)
  assert.equal(store.memories(group).length, 1)
  assert.equal(store.memories(app).find(item => item.kind === 'private')?.target, 'same')
  assert.equal(schedules.records(app).length, 3)
  assert.equal(schedules.records(group).length, 1)
  assert.equal(schedules.records(app).at(-1)?.status, 'cancelled')
  assert.deepEqual(schedules.records(otherScopes[0])[0].content, { type: 'file', source: 'report.txt' })
  assert.equal(schedules.list(otherScopes[0], {}).tasks.length, 0)
})

test('定时消息支持原位修改并拒绝跨会话、过期表单和发送中的变更', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = { db } as MessageStore
  const schedules = new ScheduledMessages(store)
  const permission = new ConversationPermission(group, {} as QQApi, '', '', '', new AbortController().signal, () => true)
  const bridge = new QQBridge(permission, store, { id: 'test', name: 'test' }, () => {}, schedules)
  await bridge.call('qq_schedule_send', { send_at: '2099-12-31T16:30:00.123Z', message: { type: 'text', text: 'initial' } })
  const [draft] = schedules.records(group)
  const { ref } = draft
  const message = { type: 'file' as const, source: 'report.txt' }
  for (const other of otherScopes) {
    assert.throws(() => schedules.update(other, { ref, message }))
    assert.throws(() => schedules.delete(other, draft))
  }
  await assert.rejects(bridge.call('qq_schedule_update', { ref }))
  await assert.rejects(bridge.call('qq_schedule_update', { ref, send_at: '2000-01-01T00:00:00Z' }))
  await bridge.call('qq_schedule_update', { ref, message })
  assert.equal(schedules.records(group)[0].at, draft.at)
  assert.throws(() => schedules.update(group, { ref, message, version: draft.version }))
  assert.throws(() => schedules.delete(group, draft))
  await bridge.call('qq_schedule_update', { ref, send_at: '2099-12-31T18:00:00Z' })
  assert.deepEqual(schedules.list(group, {}).tasks, [{ ref, message, send_at: '2100-01-01T02:00:00+08:00' }])
  const [pending] = schedules.records(group)
  db.exec('UPDATE scheduled_messages SET at=1')
  assert.deepEqual(schedules.claim(group.appId)?.content, message)
  assert.throws(() => schedules.update(group, { ref, message }))
  assert.throws(() => schedules.delete(group, schedules.records(group)[0]))
  schedules.finish(ref, 'sent')
  assert.throws(() => schedules.delete(group, pending))
  schedules.delete(group, schedules.records(group)[0])
  assert.deepEqual(schedules.records(group), [])
})
