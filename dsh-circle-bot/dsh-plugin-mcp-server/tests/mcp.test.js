import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { CircleSessions } from '../../dsh-plugin-circle-api/sessions.js'
import { createSessionTools } from '../session.js'
import { createMcpHandler } from '../http.js'
import { historyPage } from '../history.js'
import { parseToolArguments } from '../tools.js'

const historyArgs = { sinceSeq: -1, role: 'all', includeToolCalls: false, maxCharsPerMessage: 1000 }
const state = { cursor: 0, running: false, queue: [], pendingInput: [] }
const event = (seq, text) => ({ seq, time: seq, type: 'user/message', data: { content: [{ type: 'text', text }] } })

function fixture(overrides = {}, events = [], jobs = { list: () => [] }) {
  const calls = []
  const controller = {
    state: async () => state,
    prompt: async request => { calls.push(request); return { accepted: true } },
    ...overrides
  }
  const sessions = new CircleSessions({ sessionController: controller, jobs }, '.')
  return { call: createSessionTools(controller, { readSession: async () => ({ events }) }, 'session-test', sessions), calls }
}

test('history reads actual DSH user shape and removes embedded tool calls and reasoning', () => {
  const events = [event(0, 'hello'), { seq: 1, type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: 'private' }, { type: 'text', text: 'reply' }, { type: 'tool-call', name: 'shell', arguments: '{}' }] } } }, { seq: 2, type: 'tool/call', data: { name: 'shell', arguments: '{}' } }]
  const result = historyPage(events, historyArgs)
  assert.deepEqual(result.messages.map(item => item.text), ['hello', 'reply'])
  assert.equal(result.nextSeq, 2)
  assert.equal(historyPage(events, { ...historyArgs, includeToolCalls: true }).messages.length, 3)
})

test('history paginates without skipping events and advances past filtered events', () => {
  const events = Array.from({ length: 102 }, (_, seq) => event(seq, `message ${seq}`))
  const first = historyPage(events, historyArgs)
  assert.equal(first.messages.length, 100)
  assert.equal(first.nextSeq, 99)
  assert.equal(first.hasMore, true)
  assert.equal(historyPage(events, { ...historyArgs, sinceSeq: first.nextSeq }).messages.length, 2)
  assert.equal(historyPage(events, { ...historyArgs, role: 'assistant' }).nextSeq, 101)
  assert.equal(historyPage(events, { ...historyArgs, maxCharsPerMessage: 1 }).truncated, true)
})

test('history snapshots live text and bounded tool statuses without advancing the durable cursor', async () => {
  const events = []
  const append = (type, data) => events.push({ seq: events.length, type, data })
  append('turn/start', { turn: 1 })
  append('tool/call', { turn: 1, callId: 'old', name: 'old' })
  append('turn/end', { turn: 1 })
  append('turn/start', { turn: 2 })
  append('assistant/message', { turn: 2, message: { content: [{ type: 'text', text: 'done' }] } })
  for (let i = 0; i < 7; i++) {
    append('tool/call', { turn: 2, callId: String(i), name: 'tool' + i, arguments: 'hidden' })
  }
  for (let i = 5; i >= 0; i--) {
    append('tool/result', { turn: 2, message: { toolCallId: String(i), isError: i === 4, content: [{ type: 'text', text: 'hidden' }] } })
  }
  append('step/start', { turn: 2, step: 3 })
  const cursor = events.length - 1
  const activeAttempt = { turn: 2, step: 3, stream: [
    { type: 'reasoning-chunks', texts: ['hidden'] },
    { type: 'tool-call-chunks', args: ['hidden'] },
    { type: 'text-chunks', texts: ['pro', 'gress'] },
    { type: 'chunk', chunk: { type: 'text-delta', text: '!' } }
  ] }
  let closed = false
  let running = true
  const { call } = fixture({
    state: async () => ({ ...state, running, cursor: events.length - 1 }),
    async *follow(request) {
      assert.deepEqual(request, { address: { kind: 'session', sessionId: 'session-test' }, assistantStream: true, maxMessages: 1 })
      try {
        yield { type: 'snapshot', cursor, assistantStream: { activeAttempt } }
        assert.fail('should not wait for updates')
      } finally { closed = true }
    }
  }, events)
  const page = await call('dsh_history', { role: 'assistant', maxCharsPerMessage: 8 })
  assert.equal(closed, true)
  assert.equal(page.running, true)
  assert.equal(page.nextSeq, cursor)
  assert.deepEqual(page.messages.map(item => item.text), ['done'])
  assert.deepEqual(page.progress.partial, { text: 'progress', truncated: true })
  assert.equal(page.progress.turn, 2)
  assert.equal(page.progress.step, 3)
  assert.deepEqual(page.progress.tools, {
    total: 7, running: 1, failed: 1, recent: [
      { name: 'tool2', status: 'completed' }, { name: 'tool3', status: 'completed' },
      { name: 'tool4', status: 'failed' }, { name: 'tool5', status: 'completed' }, { name: 'tool6', status: 'running' }
    ]
  })
  assert.ok(!JSON.stringify(page).includes('hidden'))
  assert.deepEqual((await call('dsh_history', { role: 'user' })).progress, { turn: 2, step: 3 })
  append('assistant/message', { turn: 2, step: 3, message: { content: [{ type: 'text', text: 'progress!' }] } })
  const next = await call('dsh_history', { sinceSeq: cursor })
  assert.deepEqual(next.messages.map(item => item.text), ['progress!'])
  assert.equal(next.progress.partial, undefined)
  append('turn/end', { turn: 2 })
  running = false
  const end = await call('dsh_history', { sinceSeq: next.nextSeq })
  assert.equal(end.running, false)
  assert.equal(end.progress, undefined)
  assert.deepEqual(end.messages, [])
})

test('validation rejects malformed calls before accessing DSH', async () => {
  for (const [name, args] of [['dsh_status', { waitMs: 1.5 }], ['dsh_history', { ...historyArgs, sinceSeq: -2 }], ['dsh_send', { prompt: ' ', mode: 'queue', idempotencyKey: 'k' }], ['dsh_status', { extra: true }], ['toString', {}]]) assert.throws(() => parseToolArguments(name, args))
  const { call, calls } = fixture()
  await assert.rejects(call('dsh_send', {}))
  assert.equal(calls.length, 0)
})

test('single and batch admission use deterministic distinct request IDs', async () => {
  const { call, calls } = fixture()
  const input = { prompt: 'task', mode: 'queue', idempotencyKey: 'key', images: [{ mediaType: 'image/png', data: 'YQ==' }] }
  const first = await call('dsh_send', input)
  assert.equal(first.requestId, (await call('dsh_send', input)).requestId)
  const batch = await call('dsh_send_batch', { prompts: ['one', 'two'], idempotencyKey: 'key' })
  assert.equal(new Set([first.requestId, ...batch.map(item => item.requestId)]).size, 3)
  assert.equal(calls[0].content[1].type, 'image')
  assert.equal(first.turnId, null)
})

test('batch reports accepted prefix and retry resumes with same IDs', async () => {
  let failing = true
  const seen = []
  const { call } = fixture({ prompt: async request => {
    seen.push(request.requestId)
    if (failing && seen.length === 2) throw new Error('offline')
    return { accepted: true }
  } })
  const args = { prompts: ['one', 'two'], idempotencyKey: 'batch' }
  await assert.rejects(call('dsh_send_batch', args), error => {
    const detail = JSON.parse(error.message)
    assert.equal(detail.accepted.length, 1)
    assert.equal(detail.failedIndex, 1)
    return true
  })
  failing = false
  await call('dsh_send_batch', args)
  assert.deepEqual(seen.slice(0, 2), seen.slice(2))
})

test('status limits log to snapshot cursor and returns wait state without reply text', async () => {
  const events = [{ seq: 0, type: 'turn/start', data: { turn: 1 } }, { seq: 1, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }]
  const { call } = fixture({ wait: async () => ({ state: { ...state, running: true }, output: { text: 'hidden' } }) }, events)
  const result = await call('dsh_status', { waitMs: 10 })
  assert.equal(result.running, true)
  assert.equal(result.turn.turn, 1)
  assert.equal(result.lastTurn, null)
  assert.equal(JSON.stringify(result).includes('hidden'), false)
})

test('interrupt removes queue before cancelling, tolerates consumed items and awaits cancellation', async () => {
  const operations = []
  const { call } = fixture({
    state: async () => ({ ...state, running: true, queue: [{ id: 'a' }, { id: 'b' }] }),
    updateQueue: async ({ itemId }) => {
      operations.push(itemId)
      if (itemId === 'b') throw Object.assign(new Error('claimed'), { code: 'session/queue-item-not-found' })
      return { accepted: true }
    },
    cancel: async () => { operations.push('cancel'); return { accepted: true } },
    wait: async () => { operations.push('wait'); return { state } }
  })
  assert.deepEqual(await call('dsh_interrupt', { clearQueue: true, waitMs: 10 }), { cancelled: true, removed: 1, background: 0 })
  assert.deepEqual(operations, ['a', 'b', 'cancel', 'wait'])
})

test('interrupt propagates wait failures and caller cancellation', async () => {
  const { call } = fixture({ wait: async () => { throw new Error('disconnected') } })
  await assert.rejects(call('dsh_interrupt', { clearQueue: false, waitMs: 10 }), /disconnected/)
  await assert.rejects(call('dsh_status', {}, AbortSignal.abort(new Error('aborted'))), /aborted/)
})

test('MCP HTTP client initializes, lists seven tools, calls and receives validation errors', async t => {
  const { call } = fixture()
  const handler = createMcpHandler(call, 'test-token')
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = new URL(`http://127.0.0.1:${server.address().port}/mcp`)
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  t.after(async () => { await client.close(); await handler.close(); await new Promise(resolve => server.close(resolve)) })
  assert.equal((await fetch(url, { method: 'POST' })).status, 401)
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer test-token' } } }))
  assert.equal((await client.listTools()).tools.length, 7)
  const result = await client.callTool({ name: 'dsh_send', arguments: { prompt: 'hello', mode: 'queue', idempotencyKey: 'http' } })
  assert.equal(JSON.parse(result.content[0].text).accepted, true)
  assert.equal((await client.callTool({ name: 'dsh_status', arguments: { waitMs: -1 } })).isError, true)
  assert.equal((await client.callTool({ name: 'dsh_status', arguments: {} })).isError, undefined)
})

test('interrupt collects late job settlements even for an idle session and preserves unrelated work', async () => {
  const owner = 'session-test'
  const records = [
    { id: 'active', owner, status: 'running' }, { id: 'ending', owner, status: 'stopping' },
    { id: 'other', owner: 'other', status: 'running' }, { id: 'unowned', status: 'running' },
    { id: 'done', owner, status: 'completed' },
  ]
  const waits = new Map()
  const killed = []
  const { call } = fixture({}, [], {
    list: () => records,
    wait: (id, timeout, caller) => {
      assert.equal(caller, owner)
      return new Promise(resolve => waits.set(id, resolve))
    },
    kill: (id, caller) => {
      assert.equal(caller, owner)
      assert.ok(waits.has(id))
      killed.push(id)
    },
  })
  assert.deepEqual(await call('dsh_interrupt'), { cancelled: false, removed: 0, background: 2 })
  assert.deepEqual(killed, ['active'])
  assert.deepEqual([...waits.keys()], ['active', 'ending'])
  for (const settle of waits.values()) settle({ status: 'killed' })
})
