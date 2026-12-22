import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import timers from 'node:timers/promises'
import { generateImage } from '../server/mcps/image/tools.js'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { MCPRuntime } from '../server/mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import { ConversationPermission } from '../server/mcps/qqbot-mcp-bridge/ConversationPermission.js'
import type { QQApi } from '../server/qqbot-sdk/QQApi.js'
import type { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'

const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const imageSettings = { baseUrl: 'https://image.test/v1', model: 'example', size: '', quality: '', apiKey: 'test-key' }

test('生图与 DeepSeek 配置独立持久化，切换地址需要新密钥，移除后工具停用', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-image-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const config = new MCPConfig(directory)
  assert.equal(config.publicImageSettings().model, 'gpt-image-2.6-sunburst')
  const settings = { baseUrl: 'https://example.org/v1', model: 'image-model', apiKey: 'test-image' }
  await config.saveImage(settings)
  await config.saveDeepSeek({ baseUrl: 'https://example.com', apiKey: 'test-web', useFetchApi: true })
  await config.saveImage({ ...settings, model: 'updated', apiKey: '' })
  await config.save(config.publicSettings())
  const loaded = new MCPConfig(directory)
  await loaded.load()
  assert.equal(loaded.imageSettings()?.apiKey, settings.apiKey)
  assert.equal(loaded.publicImageSettings().model, 'updated')
  assert.ok(!('apiKey' in loaded.publicImageSettings()))
  await assert.rejects(loaded.saveImage({ ...settings, baseUrl: 'https://example.net', apiKey: '' }))
  await loaded.saveImage({ clear: true })
  assert.equal(loaded.deepSeekSettings()?.apiKey, 'test-web')
  assert.equal(loaded.publicDeepSeekSettings().useFetchApi, true)
  const runtime = new MCPRuntime(loaded.entries, { definitions: () => [] } as unknown as QQBridge, key => key === 'mcp:image/image_generate', false, undefined, undefined, loaded.imageSettings())
  assert.deepEqual(await runtime.tools(new AbortController().signal), [])
})

test('图片工具仅使用服务端会话，支持自动命名、相对路径和 URL 图片，拦截越界路径', async t => {
  const scope = { appId: '123', kind: 'group', target: '456' }
  const bridge = { permission: { scope, check() {} }, definitions: () => [] } as unknown as QQBridge
  const config = new MCPConfig()
  const settings = { ...imageSettings, size: '1024x1024', quality: 'high' }
  const runtime = new MCPRuntime(config.entries, bridge, key => key === 'mcp:image/image_generate', false, undefined, undefined, settings)
  t.after(() => runtime.close())
  const requests: object[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL | string, options: RequestInit) => {
    const target = new URL(url)
    if (target.hostname === 'cdn.test') {
      assert.equal(options.headers, undefined)
      return new Response(Buffer.from(data, 'base64'))
    }
    const body = JSON.parse(String(options.body))
    if (target.hostname === 'image.test') {
      requests.push(body)
      assert.equal(target.pathname, '/v1/images/generations')
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-key')
      return Response.json({ data: [requests.length === 1 ? { b64_json: data } : { url: 'https://cdn.test/image.png' }] })
    }
    assert.equal(target.pathname, '/circle-api/workspace/write')
    assert.deepEqual(body.source, scope)
    assert.equal(body.encoding, 'base64')
    assert.equal(body.write, data)
    return Response.json({ path: body.path })
  })
  const signal = new AbortController().signal
  const [tool] = await runtime.tools(signal)
  assert.match(tool.description, /"model":"example","size":"1024x1024","quality":"high"/)
  assert.doesNotMatch(tool.description, /test-key|image\.test/)
  assert.deepEqual(tool.parameters.required, ['prompt'])
  assert.ok(!('response_format' in tool.parameters.properties))
  const overrides = { size: '1536x1024', quality: 'medium', background: 'transparent', output_format: 'webp', output_compression: 0 }
  const legacyOptions = { style: 'natural', quality: 'hd' }
  for (const key of Object.keys({ ...overrides, ...legacyOptions })) assert.ok(key in tool.parameters.properties)
  const generate = async (args: object) => {
    const result = await tool.execute('call', { prompt: 'cat', ...args }, signal)
    assert.equal(result.content.length, 1)
    const block = result.content[0]
    assert.equal(block.type, 'text')
    const saved = JSON.parse(block.text)
    assert.deepEqual(Object.keys(saved).sort(), ['bytes', 'mimeType', 'path', 'time'])
    assert.equal(saved.bytes, Buffer.byteLength(data, 'base64'))
    assert.equal(saved.mimeType, 'image/png')
    return saved
  }
  assert.match((await generate({})).path, /^image-[\da-f-]+\.png$/)
  assert.equal((await generate({ path: 'art/portrait.webp', ...overrides })).path, 'art/portrait.png')
  await generate(legacyOptions)
  assert.equal((await generate({ path: 'art/cat' })).path, 'art/cat.png')
  await assert.rejects(generate({ path: '../other.png' }))
  await assert.rejects(generate({ source: { ...scope, kind: 'private' } }))
  await assert.rejects(generate({ model: 'other' }))
  await assert.rejects(generate({ response_format: 'url' }), /response_format/)
  await assert.rejects(generate({ response_format: 'b64_json' }), /response_format/)
  await assert.rejects(generate({ size: 'wide' }))
  await assert.rejects(generate({ output_format: 'jpeg', background: 'transparent' }))
  await assert.rejects(generate({ output_format: 'webp', output_compression: 101 }))
  await assert.rejects(generate({ output_format: 'png', output_compression: 45 }))
  const defaults = { prompt: 'cat', model: settings.model, size: '1024x1024', quality: 'high', n: 1 }
  assert.deepEqual(requests, [defaults, { ...defaults, ...overrides }, { ...defaults, ...legacyOptions }, defaults])
})

test('参考图按顺序上传 QQ 引用和工作区文件，混合外链走 JSON，禁止越权和无原图的蒙版', async t => {
  const scope = { appId: '123', kind: 'group' as const, target: '456' }
  const ref = 'm_12345678-1234-1234-1234-123456789012'
  const signal = new AbortController().signal
  const permission = new ConversationPermission(scope, {} as QQApi, 'message', ref, 'user', signal, () => true)
  const store = {
    find(source: unknown, id: string) {
      assert.deepEqual(source, scope)
      assert.equal(id, ref)
      return { images: [{ url: 'https://qpic.cn/source.png' }], raw: {} }
    },
    quote: () => ({ attachments: [{ image: true }, { image: true, url: 'https://qpic.cn/quote.png' }] }),
  } as unknown as MessageStore
  const bridge = new QQBridge(permission, store, { id: 'bot', name: 'Bot' }, () => {})
  const allowed = new Set(['mcp:image/image_generate'])
  const settings = { ...imageSettings, baseUrl: 'https://image.test/v1/images/generations', quality: 'high' }
  const runtime = new MCPRuntime(new MCPConfig().entries, bridge, key => allowed.has(key), false, undefined, undefined, settings)
  t.after(() => runtime.close())
  const [tool] = await runtime.tools(signal)
  const generate = (images?: unknown[], mask?: string) => tool.execute('edit', { prompt: 'edit', images, mask, output_format: 'webp', output_compression: 0 }, signal)
  const bodies: BodyInit[] = []
  const downloads: string[] = []
  const jpeg = Buffer.from([255, 216, 255, 0])
  t.mock.method(globalThis, 'fetch', async (url: URL | string, options: RequestInit) => {
    const target = new URL(url)
    if (target.hostname === 'qpic.cn') {
      assert.equal(options.headers, undefined)
      downloads.push(target.pathname)
      return new Response(Buffer.from(data, 'base64'))
    }
    if (target.hostname === 'image.test') {
      assert.equal(target.pathname, '/v1/images/edits')
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-key')
      bodies.push(options.body!)
      return Response.json({ data: [{ b64_json: data }] })
    }
    const body = JSON.parse(String(options.body))
    assert.deepEqual(body.source, scope)
    if (target.pathname === '/circle-api/workspace/read') return Response.json({ data: body.path === 'mask.png' ? data : jpeg.toString('base64') })
    assert.equal(target.pathname, '/circle-api/workspace/write')
    return Response.json({ path: body.path })
  })
  await assert.rejects(generate([{ ref }]), /QQ image access is disabled/)
  await assert.rejects(generate(['file.png']), /Workspace image access is disabled/)
  allowed.add('mcp:qq/qq_view_image')
  allowed.add('mcp:workspace/workspace_read_image')
  await assert.rejects(generate(undefined, 'mask.png'), /蒙版/)
  await assert.rejects(generate([]))
  await assert.rejects(generate(Array(17).fill('img.png')))
  await assert.rejects(generate(['../other.png']))
  await assert.rejects(generate(['http://localhost/file.png']))
  await assert.rejects(generate(['https://user:secret@example.org/img']))
  await assert.rejects(generate(['file.jpg'], 'mask.jpg'), /PNG/)
  const result = await generate([{ ref, index: 2, quoted: true }, 'file.jpg'], 'mask.png')
  assert.ok(!JSON.stringify(result).includes(data))
  const form = bodies[0]
  assert.ok(form instanceof FormData)
  assert.equal(form.get('quality'), 'high')
  assert.equal(form.get('output_compression'), '0')
  const files = form.getAll('image[]') as File[]
  assert.deepEqual(files.map(file => file.type), ['image/png', 'image/jpeg'])
  assert.deepEqual(Buffer.from(await files[1].arrayBuffer()), jpeg)
  assert.equal((form.get('mask') as File).type, 'image/png')
  await generate(['ref:' + ref])
  assert.ok(bodies[1] instanceof FormData && bodies[1].get('image') instanceof File)
  assert.deepEqual(downloads, ['/quote.png', '/source.png'])
  await generate(['https://cdn.test/reference.png', 'file.jpg'])
  assert.deepEqual(JSON.parse(String(bodies[2])).images, [
    { image_url: 'https://cdn.test/reference.png' }, { image_url: 'data:image/jpeg;base64,' + jpeg.toString('base64') },
  ])
  assert.equal(bodies.length, 3)
})

test('生图遇到 502、503 复用原请求，下载重试独立且仅生图携带密钥', async t => {
  const waits = t.mock.method(timers, 'setTimeout', async () => {})
  const keys: string[] = []
  let downloads = 0
  t.mock.method(globalThis, 'fetch', async (url: URL | string, options: RequestInit) => {
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(String(options.body)), { prompt: 'cat', model: 'example', n: 1 })
      const key = new Headers(options.headers).get('idempotency-key')
      assert.ok(key)
      keys.push(key)
      if (keys.length === 1) return new Response('Bad Gateway', { status: 502 })
      if (keys.length === 2) return new Response('Unavailable', { status: 503 })
      return Response.json({ data: [{ url: 'https://cdn.test/cat.png' }] })
    }
    assert.equal(String(url), 'https://cdn.test/cat.png')
    assert.equal(options.headers, undefined)
    downloads++
    if (downloads === 1) return new Response(null, { status: 504 })
    return new Response(Buffer.from(data, 'base64'))
  })
  const generate = () => generateImage(imageSettings, 'cat', new AbortController().signal)
  assert.equal((await generate()).type, 'image/png')
  assert.deepEqual(keys, [keys[0], keys[0], keys[0]])
  assert.equal(downloads, 2)
  assert.deepEqual(waits.mock.calls.map(call => call.arguments[0]), [1000, 2000, 1000])
  await generate()
  assert.equal(keys.length, 4)
  assert.notEqual(keys[0], keys[3])
})

test('持续失败保留阶段、次数和请求 ID，隐藏密钥及签名地址', async t => {
  t.mock.method(timers, 'setTimeout', async () => {})
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { message: 'upstream unavailable test-key https://cdn.test/?signature=private Bearer other-secret' },
  }, { status: 503, headers: { 'x-request-id': 'req-123, req-456' } }))
  await assert.rejects(generateImage(imageSettings, 'cat', new AbortController().signal), (error: Error) => {
    assert.match(error.message, /图片生成.*第 3 次.*HTTP 503 → HTTP 503 → HTTP 503.*upstream unavailable.*req-123/)
    assert.doesNotMatch(error.message, /test-key|cdn\.test|private|other-secret/)
    return true
  })
  assert.equal(request.mock.callCount(), 3)
})

test('生图服务暂无可用账号时延长等待', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { message: 'No available compatible accounts' },
  }, { status: 503 }))
  const waits = t.mock.method(timers, 'setTimeout', async () => {})
  await assert.rejects(generateImage(imageSettings, 'cat', new AbortController().signal), /HTTP 503.*No available compatible accounts/)
  assert.deepEqual(waits.mock.calls.map(call => call.arguments[0]), [10000, 20000])
  assert.equal(request.mock.callCount(), 3)
})

test('参数错误和超过总超时的 Retry-After 立即返回，下载失败标注阶段', async t => {
  const responses = [
    Response.json({ error: { message: 'unsupported size' }, request_id: 'req-456' }, { status: 400 }),
    Response.json({ data: [{ url: 'https://cdn.test/cat.png' }] }),
    new Response('<html>private</html>', { status: 503, headers: { 'Retry-After': '300' } }),
  ]
  const request = t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const generate = () => generateImage(imageSettings, 'cat', new AbortController().signal)
  await assert.rejects(generate(), /图片生成.*HTTP 400.*unsupported size.*req-456/)
  await assert.rejects(generate(), /图片下载.*第 1 次.*HTTP 503$/)
  assert.equal(request.mock.callCount(), 3)
})

test('取消生图立即中断重试等待', { timeout: 2000 }, async t => {
  const controller = new AbortController()
  const request = t.mock.method(globalThis, 'fetch', async () => {
    setImmediate(() => controller.abort())
    return new Response(null, { status: 503, headers: { 'Retry-After': '60' } })
  })
  await assert.rejects(generateImage(imageSettings, 'cat', controller.signal), { name: 'AbortError' })
  assert.equal(request.mock.callCount(), 1)
})
