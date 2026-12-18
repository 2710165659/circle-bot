import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket, WebSocketServer } from 'ws'
import { DshWebProxy } from '../server/http/DshWebProxy.js'
import { createManagementServer, type ManagementServices } from '../server/http/management.js'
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
  let mustChange = true
  const auth = { authenticate: (token: string) => valid && token === 'management-secret' ? { key: 'key', mustChange } : undefined, logout: async () => { valid = false } } as ManagementAuth
  const config = { entries: [{ enabled: true, transport: 'stream_http', url: `http://127.0.0.1:${(upstream.address() as any).port}/mcp/circle-bot`, headers: { Authorization: 'Bearer upstream-secret' }, catalog: [{ name: 'dsh_send' }] }] } as MCPConfig
  const proxy = new DshWebProxy(auth, config)
  const server = createManagementServer({ auth, dshWeb: proxy, assets: new Map() } as ManagementServices)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as any).port}`
  const route = `${origin}/dsh`
  t.after(() => {
    proxy.close()
    server.closeAllConnections()
    server.close()
    websocket.close()
    upstream.closeAllConnections()
    upstream.close()
  })
  assert.equal((await fetch(route)).status, 401)
  const headers = { Authorization: 'Bearer management-secret' }
  const launch = () => fetch(`${origin}/api/dsh/launch`, { method: 'POST', headers })
  assert.equal((await launch()).status, 403)
  mustChange = false
  const launched = await launch()
  assert.deepEqual(await launched.json(), { url: '/dsh/' })
  const cookie = launched.headers.get('set-cookie')!.split(';')[0]
  assert.match(launched.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict; Path=\/dsh/)
  const page = await fetch(route, { headers: { Cookie: cookie } })
  assert.match(await page.text(), /src="\/assets\/app.js"/)
  const operation = await fetch(`${route}/rpc?x=1`, { method: 'POST', headers: { Cookie: cookie, Origin: origin, Authorization: 'Bearer browser-should-not-forward' }, body: 'operation' })
  assert.equal(operation.status, 200)
  assert.deepEqual(seen.at(-1), { url: '/rpc?x=1', auth: 'Bearer upstream-secret', cookie: 'native-session=test', origin: `http://127.0.0.1:${(upstream.address() as any).port}`, body: 'operation' })
  assert.equal((await fetch(`${route}/rpc`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://foreign.test' } })).status, 403)
  assert.equal((await fetch(`${route}/redirect`, { headers: { Cookie: cookie }, redirect: 'manual' })).headers.get('location'), '/dsh/assets/app.js')
  const ws = new WebSocket(route.replace('http:', 'ws:') + '/ws', { headers: { Cookie: cookie, Origin: origin } })
  await once(ws, 'open')
  ws.send('interactive')
  assert.equal((await once(ws, 'message'))[0].toString(), 'interactive')
  const closed = once(ws, 'close')
  const logout = await fetch(`${origin}/api/logout`, { method: 'POST', headers })
  assert.equal(logout.status, 200)
  assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/)
  await closed
  for (const path of ['/', '/rpc', '/assets/app.js']) {
    assert.equal((await fetch(route + path, { headers: { Cookie: cookie } })).status, 401)
  }
  const rejected = new WebSocket(route.replace('http:', 'ws:') + '/ws', { headers: { Cookie: cookie, Origin: origin } })
  const [error] = await once(rejected, 'error')
  assert.match(error.message, /401/)
})
