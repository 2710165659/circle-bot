import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { ConversationData } from '../server/storage/ConversationData.js'
import { callMemoryTool } from '../server/mcps/memory/tools.js'
import { callTaskTool } from '../server/mcps/tasks/tools.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'

const group = { appId: '123', kind: 'group' as const, target: 'same' }
const otherScopes = [{ ...group, kind: 'private' as const }, { ...group, target: 'other' }, { ...group, appId: '456' }]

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

test('model context persists a single refreshed memory message after the system prompt', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const contexts = new ModelContextStore(db)
  for (const text of ['first', 'second']) {
    const agent = new GroupAgent(undefined, contexts)
    await agent.enqueue(group, { text }, async (_history, _signal, _count, run) => {
      run.prompt({ role: 'system', content: 'prompt', timestamp: 1 }, [], { role: 'system', content: 'memory ' + text, timestamp: 1 })
      return []
    })
  }
  const restored = new GroupAgent(undefined, contexts)
  assert.deepEqual(restored.context(group).map(entry => entry.message?.content ?? entry.text), ['prompt', 'memory second', 'first', 'second'])
})
