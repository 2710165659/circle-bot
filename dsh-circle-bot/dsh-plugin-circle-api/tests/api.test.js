import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { mkdtemp, rm, readdir, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installApiAuth } from '../auth.js'
import { createTokenActivity, tokenProjection } from '../tokens.js'
import { CircleSessions } from '../sessions.js'

test('API auth protects every HTTP path and WebSocket upgrade and restores listener', async t => {
  const server = createServer((req, res) => res.end('protected'))
  const dispose = installApiAuth(server, 'secret')
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const port = server.address().port
  for (const path of ['/', '/mcp/circle-bot', '/circle-api/sessions/create', '/unknown']) {
    assert.equal((await fetch(`http://127.0.0.1:${port}${path}`)).status, 401)
    assert.equal(await (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Authorization: 'Bearer secret' } })).text(), 'protected')
  }
  const response = await new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write('GET /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'))
    let body = ''
    socket.on('data', chunk => { body += chunk })
    socket.on('end', () => resolve(body))
    socket.on('error', reject)
  })
  assert.match(response, /401 Unauthorized/)
  dispose()
  assert.equal((await fetch(`http://127.0.0.1:${port}`)).status, 200)
})

test('conversation workspaces use chat, isolate sources, reuse after restart and serialize creation', async t => {
  const home = await mkdtemp(join(tmpdir(), 'circle-dsh-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const workspaces = new Map()
  let count = 0
  const ctx = {
    workspaceController: { create: async ({ path }) => {
      let workspace = [...workspaces.values()].find(item => item.path === path)
      if (!workspace) { workspace = { id: path, path, sessionIds: [] }; workspaces.set(path, workspace) }
      return { workspace: { ...workspace, workspaceId: workspace.id, id: undefined } }
    } },
    workspaceRegistry: { get: id => workspaces.get(id), archivedSessionIds: [] },
    sessionController: { create: async ({ workspaceId }) => { const sessionId = `session-${++count}`; workspaces.get(workspaceId).sessionIds.push(sessionId); return { sessionId } } }
  }
  const service = new CircleSessions(ctx, home)
  const source = { appId: '123', kind: 'group', target: 'abc' }
  const [first, second] = await Promise.all([service.create({ source, reuse: true }), service.create({ source, reuse: true })])
  assert.equal(first.sessionId, second.sessionId)
  assert.equal(first.path, join(home, 'chat', 'group-123-abc'))
  assert.equal((await new CircleSessions(ctx, home).create({ source, reuse: true })).sessionId, first.sessionId)
  assert.notEqual((await service.create({ source, reuse: false })).sessionId, first.sessionId)
  const keyed = await service.create({ source, idempotencyKey: 'new-key' })
  assert.equal((await service.create({ source, idempotencyKey: 'new-key' })).sessionId, keyed.sessionId)
  assert.equal((await service.create({ source, reuse: true })).sessionId, keyed.sessionId)
  assert.notEqual((await service.create({ source: { ...source, kind: 'private' }, reuse: true })).path, first.path)
  await service.assertSession({ source, sessionId: first.sessionId })
  await assert.rejects(service.assertSession({ source: { ...source, kind: 'private' }, sessionId: first.sessionId }), /current conversation/)
  assert.equal((await readdir(home)).includes('sessions'), false)
  await writeFile(join(keyed.path, 'dsh_workspace_test.md'), 'workspace content')
  assert.deepEqual((await service.workspace({ source })).map(item => item.path), ['dsh_workspace_test.md'])
  const file = await service.workspace({ source, path: 'dsh_workspace_test.md', content: true })
  assert.equal(file.content, 'workspace content')
  await service.workspace({ source, path: 'nested/test.txt', write: 'first' })
  await service.workspace({ source, path: 'nested/test.txt', write: 'second' })
  assert.equal((await service.workspace({ source, path: 'nested/test.txt', content: true })).content, 'second')
  const image = Buffer.alloc(1048577).toString('base64')
  await service.workspace({ source, path: 'art/test.png', write: image, encoding: 'base64' })
  assert.equal((await service.workspace({ source, path: 'art/test.png', content: true })).data, image)
  await assert.rejects(service.workspace({ source, path: 'art/test.png', write: 'invalid!', encoding: 'base64' }), /base64/)
  await assert.rejects(service.workspace({ source, path: '../outside.txt', write: 'x' }), /escapes/)
  await assert.rejects(service.workspace({ source, path: keyed.path, write: 'x' }), /escapes/)
  assert.equal(Buffer.from(file.data, 'base64').toString(), 'workspace content')
  await assert.rejects(service.workspace({ source, path: '../outside' }), /escapes current conversation/)
  const privateSource = { ...source, kind: 'private' }
  await assert.rejects(service.workspace({ source: privateSource, path: 'art/test.png', content: true }))
  await assert.rejects(service.workspace({ source: privateSource, path: 'dsh_workspace_test.md', content: true }))
  assert.throws(() => service.create({ source: { ...source, target: '../bad' } }))
})

test('session pagination is stable with equal timestamps and rejects malformed cursors', async () => {
  const service = new CircleSessions({ sessionQuery: { listSessions: async () => ['a', 'b', 'c'].map(id => ({ header: { id, cwd: './chat', createdAt: 10 } })) } }, tmpdir())
  const page = await service.list({ limit: 2 })
  assert.deepEqual(page.items.map(item => item.sessionId), ['c', 'b'])
  const next = await service.list({ limit: 2, cursor: page.nextCursor })
  assert.deepEqual(next.items.map(item => item.sessionId), ['a'])
  assert.equal(next.nextCursor, null)
  await assert.rejects(service.list({ cursor: 'bad' }), /Invalid/)
})

test('task completion returns only replies from the accepted request turn', async () => {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { source: { rpcId: 'request' } } },
    { seq: 2, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'reasoning', text: 'private' }, { type: 'tool-call', name: 'bash' }] } } },
    { seq: 3, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: ' \n' }] } } },
    { seq: 4, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'result' }] } } },
    { seq: 5, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 6, type: 'turn/start', data: { turn: 2 } },
    { seq: 7, type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: 'other' }] } } }
  ]
  const service = new CircleSessions({ sessionController: { state: async () => ({ queue: [] }) }, sessionQuery: { readSession: async () => ({ events }) } }, tmpdir())
  const task = await service.task({ sessionId: 's', requestId: 'request' })
  assert.equal(task.completed, true)
  assert.deepEqual(task.messages, [{ seq: 4, text: 'result' }])
})

test('inbox claims remain pending until the matching turn and only explicit removals cancel', async () => {
  const events = [{ type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, inserted: ['a', 'b'].map(rpcId => ({ source: { rpcId } })) } }]
  const service = new CircleSessions({ sessionQuery: { readSession: async () => ({ events }) } }, tmpdir())
  const read = requestId => service.task({ sessionId: 'test', requestId })
  assert.equal((await read('a')).status, 'queued')
  events.push({ type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } })
  events.push({ type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [], outcome: 'canceled' } })
  assert.equal((await read('a')).completed, false)
  assert.equal((await read('b')).status, 'cancelled')
  assert.equal((await read('b')).completed, true)
})

test('DSH 用量按北京时间和机器人汇总，排除继承事件，重试单独计数', async () => {
  const time = Date.parse('2026-12-18T16:00:00Z')
  const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 1 }
  const data = { turn: 1, step: 1, usage }
  const events = [
    { type: 'assistant/message', time, data },
    { type: 'assistant/attempt', time: time - 1, data: { turn: 1, step: 1, stream: [{ type: 'chunk', chunk: { type: 'usage', usage } }] } },
    { type: 'assistant/message', time, data },
    { type: 'llm/retry-started', time, data: { turn: 1, step: 1 } },
    { type: 'assistant/message', time, data },
  ]
  const state = events.reduce((state, event, seq) => tokenProjection.apply(state, { ...event, seq }), tokenProjection.init({}, 1))
  tokenProjection.stateSchema.parse(state)
  const home = tmpdir()
  const read = []
  const records = ['group-123-a', 'private-123-a', 'group-1234-a'].map(id => ({ header: { id, cwd: join(home, 'chat', id) }, revision: 'v1' }))
  const live = { id: records[0].header.id, header: records[0].header }
  const ctx = {
    sessionPersistence: { list: async () => records },
    sessions: { list: () => [live], get: id => id === live.id ? live : undefined },
    sessionQuery: { observeSession: async id => ({
      revision: 'v1', data: { getStates: () => ({ states: { [tokenProjection.key]: state } }) },
      [Symbol.dispose]() { read.push(id) },
    }) },
  }
  const tokens = createTokenActivity(ctx, home, { stateOf: () => state })
  const query = { appId: '123', dates: ['2026-12-18', '2026-12-19'] }
  const days = await tokens(query)
  assert.deepEqual(await tokens(query), days)
  assert.deepEqual(read, ['private-123-a'])
  assert.equal(days[0].total, 0)
  assert.deepEqual(days[1], { date: '2026-12-19', input: 40, output: 20, cacheRead: 12, cacheWrite: 4, requests: 4, total: 76 })
})
