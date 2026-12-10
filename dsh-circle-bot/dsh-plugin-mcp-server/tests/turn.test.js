import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessionTools } from '../session.js'

test('send resolves request turn from surrounding turn boundary in real DSH event shape', async () => {
  let requestId
  const events = []
  const controller = {
    prompt: async request => {
      requestId = request.requestId
      events.push({ seq: 0, type: 'turn/start', data: { turn: 4 } }, { seq: 1, type: 'user/message', data: { source: { rpcId: requestId }, content: [] } }, { seq: 2, type: 'turn/end', data: { turn: 4, reason: { kind: 'completed' } } }, { seq: 3, type: 'turn/start', data: { turn: 5 } })
      return { accepted: true }
    },
    state: async () => ({ cursor: 3, queue: [], running: true, pendingInput: [] })
  }
  const call = createSessionTools(controller, { readSession: async () => ({ events }) }, 'session')
  const result = await call('dsh_send', { prompt: 'hello', idempotencyKey: 'key', mode: 'queue' })
  assert.equal(result.turnId, 4)
  assert.equal(result.requestId, requestId)
})
