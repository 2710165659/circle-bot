import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import type { QrConnectCallbacks } from '@tencent-connect/qqbot-connector'
import { BotQrConnections } from '../server/http/BotQrConnections.js'
import { json } from '../server/http/http.js'

test('QQ 扫码凭据只交给发起会话的保存操作，刷新、取消和重复保存均使旧二维码失效', async t => {
  let callbacks: QrConnectCallbacks
  let stopped = 0
  const scans = new BotQrConnections((handlers, options) => {
    assert.equal(options?.displayQrCodeToConsole, false)
    callbacks = handlers
    handlers.onQrDisplayed?.('https://example.test/qr')
    return () => { stopped++ }
  })
  const saved: unknown[] = []
  const server = createServer((req, res) => {
    void scans.handle(req, res, req.url!, {
      appId: () => undefined,
      async configure(value, response) {
        saved.push(value)
        json(response, 200, { appId: '123' })
      },
    }, action => action())
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { scans.clear(); server.close() })
  const { port } = server.address() as { port: number }
  const post = (action: string, id?: string, session = 'first') => fetch(`http://127.0.0.1:${port}/${session}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id }),
  })
  const original = await (await post('start')).json()
  assert.equal(original.url, 'https://example.test/qr')
  const { id } = await (await post('start')).json()
  assert.equal((await post('status', original.id)).status, 410)
  callbacks!.onQrExpired?.()
  assert.deepEqual(await (await post('status', id)).json(), { id })
  callbacks!.onSuccess([{ appId: '123', appSecret: 'secret' }])
  assert.deepEqual(await (await post('status', id)).json(), { id, appId: '123' })
  assert.equal((await post('save', id, 'other')).status, 410)
  assert.equal((await post('save', id)).status, 200)
  assert.equal((await post('save', id)).status, 410)
  const next = await (await post('start')).json()
  assert.equal((await post('cancel', next.id)).status, 200)
  callbacks!.onSuccess([{ appId: '456', appSecret: 'late' }])
  assert.equal((await post('save', next.id)).status, 410)
  assert.equal(stopped, 3)
  assert.deepEqual(saved, [{ appId: '123', clientSecret: 'secret' }])
})
