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

test('source routing scopes lists and rejects sessions from a different conversation before reading or sending', async () => {
  const source = { appId: '123', kind: 'private', target: 'same' }
  let touched = false
  const call = createSessionTools({ state: async () => { touched = true; return { cursor: -1, queue: [], pendingInput: [] } } }, { readSession: async () => ({ events: [] }) }, 'wrong-default', {
    create: async args => ({ sessionId: `${args.source.kind}-session`, workspaceId: `${args.source.kind}-workspace` }),
    assertSession: async ({ source, sessionId }) => { if (sessionId !== `${source.kind}-session`) throw new Error('Wrong conversation') },
    list: async args => args
  })
  assert.equal((await call('dsh_list_sessions', { source })).workspaceId, 'private-workspace')
  await assert.rejects(call('dsh_list_sessions', { source, workspaceId: 'group-workspace' }), /current conversation/)
  await assert.rejects(call('dsh_status', { source, sessionId: 'group-session' }), /Wrong conversation/)
  assert.equal(touched, false)
  await call('dsh_status', { source })
  assert.equal(touched, true)
})
