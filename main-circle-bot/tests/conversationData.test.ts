import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConversationData } from '../server/storage/ConversationData.js'
import { callMemoryTool } from '../server/mcps/memory/tools.js'
import { callTaskTool } from '../server/mcps/tasks/tools.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'
import { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { MCPRuntime } from '../server/mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { ConversationPermission } from '../server/mcps/qqbot-mcp-bridge/ConversationPermission.js'
import type { QQApi } from '../server/qqbot-sdk/QQApi.js'
import { ScheduledMessages } from '../server/mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import { addResultTime } from '../server/custom-agent/toolResult.js'

const group = { appId: '123', kind: 'group' as const, target: 'same' }
const otherScopes = [{ ...group, kind: 'private' as const }, { ...group, target: 'other' }, { ...group, appId: '456' }]

test('QQ 历史索引回填旧消息，按会话和字面子串分页并同步发送更新与删除', t => {
  const directory = mkdtempSync(join(tmpdir(), 'circle-search-'))
  let store = new MessageStore(directory)
  t.after(() => {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const message = { id: 'one', conversation: group.target, sender: 'user', nickname: 'user', images: [], timestamp: '2026-01-01T00:00:00Z', text: '前缀中文搜索 A"b%_\\ 后缀' }
  const first = store.save(group, message, 'received', {})
  store.db.exec('DROP TRIGGER messages_fts_insert; DROP TRIGGER messages_fts_update; DROP TRIGGER messages_fts_delete; DROP TABLE messages_fts')
  store.close()
  store = new MessageStore(directory)
  for (const scope of otherScopes) store.save(scope, message, 'received', {})
  for (const query of ['中文搜', '搜索', '搜', 'a"B%_\\', ' A"b', '%_\\']) {
    assert.deepEqual(store.query(group, { query }).messages.map(item => item.ref), [first.ref])
  }
  const sent = { ...message, id: 'two', text: '中文搜索 A"b123' }
  const second = store.save(group, sent, 'sent', {})
  const page = store.query(group, { query: '中文搜索', limit: 1 })
  assert.equal(page.next, second.ref)
  assert.deepEqual(store.query(group, { query: '中文搜索', before: page.next }).messages.map(item => item.ref), [first.ref])
  assert.equal(store.query(group, { query: '中文搜索', direction: 'sent', contextOnly: true }).messages.length, 1)
  assert.equal(store.query(group, { query: 'a"b%_' }).messages.length, 1)
  assert.equal(store.query(group, { query: '搜🙂' }).messages.length, 0)
  store.save(group, { ...sent, text: '搜🙂更新后' }, 'sent', {})
  assert.equal(store.query(group, { query: '中文搜索' }).messages.length, 1)
  assert.equal(store.query(group, { query: '搜🙂' }).messages[0].ref, second.ref)
  assert.equal(store.query(group, { query: '🙂更新' }).messages[0].ref, second.ref)
  store.db.prepare('DELETE FROM messages WHERE ref=?').run(first.ref)
  assert.equal(store.query(group, { query: '中文搜索' }).messages.length, 0)
  store.db.exec("INSERT INTO messages_fts(messages_fts,rank) VALUES('integrity-check',1)")
})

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

test('合并工具只声明会话获准的操作，保留严格参数校验和后台权限', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const data = new ConversationData(db)
  const signal = new AbortController().signal
  const permission = new ConversationPermission(group, {} as QQApi, '', '', '', signal, () => true)
  const bridge = new QQBridge(permission, { db, data } as MessageStore, { id: 'test', name: 'test' }, () => {})
  const grants = new Set(['memory_add', 'memory_list', 'task_create', 'task_list', 'qq_history', 'qq_view_image', 'workspace_read', 'workspace_read_image'])
  const runtime = new MCPRuntime(new MCPConfig().entries, bridge, key => grants.has(key.split('/')[1]))
  t.after(() => runtime.close())
  const tools = await runtime.tools(signal)
  assert.deepEqual(tools.map(tool => tool.name), ['qq_history', 'workspace', 'memory', 'task'])
  const [history, workspace, memory, task] = tools
  assert.ok(!('pattern' in history.parameters.properties.start))
  assert.ok(!('$schema' in history.parameters))
  await assert.rejects(history.execute('a', { start: 'invalid' }, signal), /Invalid tool arguments/)
  assert.deepEqual(workspace.parameters.properties.action.enum, ['read'])
  await assert.rejects(workspace.execute('b', { action: 'read_image', path: 'a.png' }, signal), /disabled/)
  await memory.execute('c', { action: 'add', content: 'brief' }, signal)
  const [saved] = data.memories(group)
  await assert.rejects(memory.execute('d', { action: 'delete', id: saved.id }, signal), /disabled/)
  await assert.rejects(memory.execute('e', { action: 'list', content: 'extra' }, signal))
  grants.delete('memory_add')
  await assert.rejects(memory.execute('f', { action: 'add', content: 'long' }, signal), /disabled/)
  assert.equal(data.memories(group).length, 1)
  await task.execute('g', { action: 'create', at: '2099-01-01T12:00:00+08:00', prompt: 'check' }, signal)
  assert.equal(data.tasks(group)[0].prompt, 'check')
  assert.equal(data.tasks(otherScopes[0]).length, 0)
})

test('定时消息支持原位修改并拒绝跨会话、过期表单和发送中的变更', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = { db } as MessageStore
  const schedules = new ScheduledMessages(store)
  const permission = new ConversationPermission(group, {} as QQApi, '', '', '', new AbortController().signal, () => true)
  const bridge = new QQBridge(permission, store, { id: 'test', name: 'test' }, () => {}, schedules)
  const runtime = new MCPRuntime(new MCPConfig().entries, bridge, key => key.startsWith('mcp:qq/qq_schedule_'))
  t.after(() => runtime.close())
  const [schedule] = await runtime.tools(permission.signal)
  assert.equal(schedule.name, 'qq_schedule')
  await schedule.execute('create', { action: 'create', send_at: '2099-12-31T16:30:00.123Z', message: { type: 'text', text: 'initial' } }, permission.signal)
  const [draft] = schedules.records(group)
  const { ref } = draft
  const message = { type: 'file' as const, source: 'report.txt' }
  for (const other of otherScopes) {
    assert.throws(() => schedules.update(other, { ref, message }))
    assert.throws(() => schedules.delete(other, draft))
  }
  await assert.rejects(bridge.call('qq_schedule_update', { ref }))
  await assert.rejects(bridge.call('qq_schedule_update', { ref, send_at: '2000-01-01T00:00:00Z' }))
  await schedule.execute('edit', { action: 'update', ref, message }, permission.signal)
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

test('周期唤醒按原计划跳过错过的周期，失败和重启后继续，过期表单无法覆盖下一次', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const data = new ConversationData(db)
  const at = '2032-01-02T00:15:00.123+08:00'
  const due = Date.parse(at)
  const hour = 3600000
  let now = due - 1
  t.mock.method(Date, 'now', () => now)
  const task = (name: string, args: object) => callTaskTool(data, group, name, args)
  assert.throws(() => task('task_create', { at, prompt: 'check', repeat: 'invalid' }))
  task('task_create', { at, prompt: 'check', repeat: 'hourly' })
  const [{ id, version }] = data.tasks(group)
  now = due + 5 * hour
  assert.equal(data.claim(group.appId)?.at, at)
  assert.equal(data.claim(group.appId), undefined)
  data.finish(id, 'failed')
  assert.equal(data.tasks(group)[0].dueAt, due + 6 * hour)
  assert.equal(data.tasks(group)[0].error, 'failed')
  assert.throws(() => data.saveTask(group, 'stale', undefined, id, { version }))
  assert.throws(() => data.deleteTask(group, id, 'pending', version))
  task('task_update', { id, repeat: 'weekly' })
  task('task_update', { id, prompt: 'changed' })
  now = due + 6 * hour
  assert.equal(data.claim(group.appId)?.prompt, 'changed')
  const restarted = new ConversationData(db)
  restarted.recoverInterrupted()
  const [next] = restarted.tasks(group)
  assert.equal(next.status, 'pending')
  assert.equal(next.dueAt, now + 7 * 24 * hour)
  assert.equal(next.error, 'Service interrupted')
  task('task_update', { id, repeat: 'once' })
  now = next.dueAt
  assert.equal(restarted.claim(group.appId)?.id, id)
  restarted.finish(id)
  assert.equal(restarted.tasks(group)[0].status, 'completed')
  assert.equal(restarted.claim(group.appId), undefined)
})

test('每月定时消息按北京时间处理闰年和短月，原位编辑保留日期，发送中断后跳到下一次', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = { db } as MessageStore
  const schedules = new ScheduledMessages(store)
  const permission = new ConversationPermission(group, {} as QQApi, '', '', '', new AbortController().signal, () => true)
  const bridge = new QQBridge(permission, store, { id: 'test', name: 'test' }, () => {}, schedules)
  const time = (date: string) => `${date}T00:30:00.123+08:00`
  let now = Date.parse(time('2032-01-01'))
  t.mock.method(Date, 'now', () => now)
  const message = { type: 'text', text: 'check' }
  await bridge.call('qq_schedule_send', { send_at: time('2032-01-31'), message, repeat: 'monthly' })
  const [draft] = schedules.records(group)
  const { ref } = draft
  now = draft.at
  assert.equal(schedules.claim(group.appId)?.ref, ref)
  schedules.finish(ref, 'sent')
  assert.equal(schedules.claim(group.appId), undefined)
  assert.throws(() => schedules.delete(group, draft))
  assert.deepEqual(schedules.list(group, {}).tasks, [{ ref, send_at: time('2032-02-29'), message, repeat: 'monthly' }])
  const [current] = schedules.records(group)
  const file = { type: 'file' as const, source: 'report.txt' }
  schedules.update(group, { ref, version: current.version, send_at: time('2032-02-29'), repeat: 'monthly', message: file })
  now = current.at
  assert.deepEqual(schedules.claim(group.appId)?.content, file)
  schedules.finish(ref, 'failed', 'QQ 403')
  assert.equal(schedules.list(group, {}).tasks[0].send_at, time('2032-03-31'))
  now = Date.parse(time('2033-02-02'))
  assert.equal(schedules.claim(group.appId)?.ref, ref)
  schedules.recoverInterrupted()
  assert.equal(schedules.list(group, {}).tasks[0].send_at, time('2033-02-28'))
  assert.equal(schedules.claim(group.appId), undefined)
  await bridge.call('qq_schedule_update', { ref, repeat: 'daily' })
  now = Date.parse(time('2033-02-28'))
  assert.equal(schedules.claim(group.appId)?.ref, ref)
  schedules.finish(ref, 'sent')
  assert.equal(schedules.list(group, {}).tasks[0].send_at, time('2033-03-01'))
  assert.equal(schedules.records(group)[0].detail, null)
  await bridge.call('qq_schedule_cancel', { ref })
  assert.deepEqual(schedules.list(group, {}).tasks, [])
})
