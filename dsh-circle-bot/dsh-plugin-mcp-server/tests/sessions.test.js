import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessionTools } from '../session.js'

test('new session sends asynchronously and explicit sessionId routes follow-up tools', async () => {
  let admitted
  const controller = { prompt: async args => { admitted = args; return { accepted: true } }, state: async args => ({ cursor: -1, running: false, queue: [], pendingInput: [], sessionId: args.sessionId }) }
  const query = { readSession: async () => ({ events: [] }) }
  const service = { create: async args => { assert.equal(args.reuse, false); return { sessionId: 'new', workspaceId: 'w' } }, list: async args => ({ items: [], nextCursor: args.cursor ?? null }) }
  const call = createSessionTools(controller, query, '', service)
  const created = await call('dsh_new_session', { source: { appId: 'a', kind: 'private', target: 'p' }, prompt: 'task', idempotencyKey: 'key' })
  assert.equal(created.sessionId, 'new')
  assert.equal(admitted.sessionId, 'new')
  assert.equal(created.accepted, true)
  assert.equal((await call('dsh_status', { sessionId: 'new' })).running, false)
  assert.deepEqual(await call('dsh_list_sessions', { limit: 1 }), { items: [], nextCursor: null })
})
