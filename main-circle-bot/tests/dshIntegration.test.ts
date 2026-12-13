import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { DshIntegration } from '../server/mcps/dsh/DshIntegration.js'
import type { MCPConfig, MCPEntry } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'

test('DSH source injection, durable completion, retry and deduplication', async t => {
  const requests: { path?: string; input: any }[] = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const input = JSON.parse(Buffer.concat(chunks).toString())
    requests.push({ path: req.url, input })
    assert.equal(req.headers.authorization, 'Bearer test')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(req.url === '/circle-api/conversations/ensure'
      ? { sessionId: 's1', workspaceId: 'w1', path: '/dsh/chat/group-1-g' }
      : { sessionId: input.sessionId, requestId: input.requestId, completed: true, status: 'completed', messages: [{ seq: 2, text: 'done' }] }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  const entry: MCPEntry = { id: 'dsh', name: 'DSH', enabled: true, transport: 'stream_http', url: `http://127.0.0.1:${address.port}/mcp/circle-bot`, headers: { Authorization: 'Bearer test' }, tools: null, catalog: [{ name: 'dsh_send' }] }
  const db = new DatabaseSync(':memory:')
  const config = { entries: [entry] } as MCPConfig
  const scope = { appId: '1', kind: 'group' as const, target: 'g' }
  const integration = new DshIntegration(db, config)
  t.after(async () => { integration.stop(); db.close(); await new Promise<void>(resolve => server.close(() => resolve())) })
  const [a, b] = await Promise.all([integration.ensure(scope), integration.ensure(scope)])
  assert.equal(a?.sessionId, 's1')
  assert.deepEqual(a, b)
  assert.equal(requests.length, 1)
  assert.equal((await integration.prepare(entry, 'dsh_send', { prompt: 'task' }, scope)).sessionId, 's1')
  assert.equal((await integration.prepare(entry, 'dsh_send', { sessionId: 'explicit' }, scope)).sessionId, 'explicit')
  assert.deepEqual((await integration.prepare(entry, 'dsh_send', { sessionId: 'explicit', source: { kind: 'private' } }, scope)).source, scope)
  assert.deepEqual(await integration.prepare(entry, 'dsh_list_sessions', { workspaceId: 'wrong' }, scope), { workspaceId: 'w1', source: scope })
  assert.deepEqual((await integration.prepare(entry, 'dsh_new_session', { source: { target: 'wrong' } }, scope)).source, scope)
  integration.track(entry, scope, 's1', 'r1')
  integration.track(entry, scope, 's1', 'r1')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dsh_tasks').get()!.n, 1)
  integration.stop()
  const restored = new DshIntegration(db, config)
  let attempts = 0
  restored.start(async (destination, result) => {
    assert.deepEqual(destination, scope)
    assert.equal(result.messages?.[0].text, 'done')
    attempts++
    if (attempts === 1) throw new Error('delivery unavailable')
  })
  while ((restored as any).polling) await new Promise(resolve => setTimeout(resolve, 10))
  await restored.poll()
  assert.equal(attempts, 2)
  await restored.poll()
  assert.equal(attempts, 2)
  assert.equal(requests.filter(item => item.path === '/circle-api/tasks/read').length, 1)
  restored.stop()
})
