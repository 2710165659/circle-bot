import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket, WebSocketServer } from 'ws'
import { DshWebProxy } from '../server/http/DshWebProxy.js'
import type { ManagementAuth } from '../server/http/ManagementAuth.js'
import type { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'

test('DSH proxy authenticates launch, streams HTTP operations and WebSockets, and revokes access', async t => {
  const seen: { url?: string; auth?: string; cookie?: string; origin?: string; body: string }[] = []
  const upstream = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push({ url: req.url, auth: req.headers.authorization, cookie: req.headers.cookie, origin: req.headers.origin, body: Buffer.concat(chunks).toString() })
    if (req.url === '/circle-api/browser/session') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ url: `http://127.0.0.1:${(upstream.address() as any).port}/?token=native` })); return }
    if (req.url === '/?token=native') { res.writeHead(303, { 'Set-Cookie': 'native-session=test; HttpOnly', Location: '/' }); res.end(); return }
    if (req.url === '/redirect') { res.writeHead(302, { Location: `http://127.0.0.1:${(upstream.address() as any).port}/assets/app.js` }); res.end(); return }
    res.setHeader('Content-Type', req.url === '/' ? 'text/html' : 'application/json')
    res.end(req.url === '/' ? '<html><script src="/assets/app.js"></script>DSH</html>' : JSON.stringify({ ok: true }))
  })
  const websocket = new WebSocketServer({ server: upstream })
  websocket.on('connection', (socket, req) => {
    assert.equal(req.headers.authorization, 'Bearer upstream-secret')
    socket.on('message', message => socket.send(message))
  })
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
  let valid = true
  const auth = { authenticate: (token: string) => valid && token === 'management-secret' ? { key: 'key', mustChange: false } : undefined } as ManagementAuth
  const config = { entries: [{ enabled: true, transport: 'stream_http', url: `http://127.0.0.1:${(upstream.address() as any).port}/mcp/circle-bot`, headers: { Authorization: 'Bearer upstream-secret' }, catalog: [{ name: 'dsh_send' }] }] } as MCPConfig
  const proxy = new DshWebProxy(auth, config)
  await proxy.listen(0)
  const origin = `http://127.0.0.1:${(proxy.server.address() as any).port}`
  t.after(async () => { await proxy.close(); websocket.close(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())) })
  assert.equal((await fetch(origin)).status, 401)
  assert.throws(() => proxy.launch('invalid', '127.0.0.1'))
  const link = proxy.launch('management-secret', '127.0.0.1')
  assert.equal(link.includes('management-secret'), false)
  const launch = await fetch(link, { redirect: 'manual' })
  assert.equal(launch.status, 303)
  const cookie = launch.headers.get('set-cookie')!.split(';')[0]
  assert.match(launch.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/)
  assert.equal((await fetch(link, { redirect: 'manual' })).status, 401)
  const page = await fetch(origin, { headers: { Cookie: cookie } })
  assert.match(await page.text(), /src="\/assets\/app.js"/)
  const operation = await fetch(`${origin}/rpc?x=1`, { method: 'POST', headers: { Cookie: cookie, Origin: origin, Authorization: 'Bearer browser-should-not-forward' }, body: 'operation' })
  assert.equal(operation.status, 200)
  assert.deepEqual(seen.at(-1), { url: '/rpc?x=1', auth: 'Bearer upstream-secret', cookie: 'native-session=test', origin: `http://127.0.0.1:${(upstream.address() as any).port}`, body: 'operation' })
  assert.equal((await fetch(`${origin}/rpc`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://foreign.test' } })).status, 403)
  assert.equal((await fetch(`${origin}/redirect`, { headers: { Cookie: cookie }, redirect: 'manual' })).headers.get('location'), '/assets/app.js')
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { headers: { Cookie: cookie, Origin: origin } })
  await once(ws, 'open')
  ws.send('interactive')
  assert.equal((await once(ws, 'message'))[0].toString(), 'interactive')
  ws.close()
  await once(ws, 'close')
  valid = false
  assert.equal((await fetch(origin, { headers: { Cookie: cookie } })).status, 401)
})
