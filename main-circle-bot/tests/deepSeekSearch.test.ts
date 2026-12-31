import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'
import { validateToolArguments, type JsonObject } from '@earendil-works/pi-ai'
import { ConversationPermission } from '../server/mcps/qqbot-mcp-bridge/ConversationPermission.js'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { MCPRuntime } from '../server/mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { MessageStore, type ConversationScope } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import { QQApi } from '../server/qqbot-sdk/QQApi.js'

const settings = { baseUrl: 'https://search.test/v1/tools', apiKey: 'test-search' }
const scope: ConversationScope = { appId: 'bot', kind: 'group', target: 'group' }
const ref = 'm_12345678-1234-1234-1234-123456789012'
const url = 'https://images.test/photo.png?token=a%2Fb%3D'
const base64 = 'R0lGODlhEAAQAA=='
const original = 'https://search-image.deepseeksvc.com/image/a%2Fb%3D'
const thumbnail = 'https://search-image.deepseeksvc.com/image/thumb'

async function searchTool(t: TestContext, api = {} as QQApi) {
  const signal = new AbortController().signal
  const allowed = new Set(['mcp:deepseek/deepseek_search'])
  const directory = await mkdtemp(join(tmpdir(), 'circle-search-'))
  const store = new MessageStore(directory)
  t.after(async () => {
    store.close()
    await rm(directory, { recursive: true, force: true })
  })
  async function tools(multimodal: boolean, conversation = scope) {
    const permission = new ConversationPermission(conversation, api, 'msg', ref, 'user', signal, () => true)
    const bridge = new QQBridge(permission, store, { id: 'bot', name: 'bot' }, () => {})
    const runtime = new MCPRuntime(new MCPConfig().entries, bridge, key => allowed.has(key), multimodal, settings)
    t.after(() => runtime.close())
    return runtime.tools(signal)
  }
  const [tool] = await tools(false)
  assert.equal(tool.name, 'deepseek_search')
  async function search(args: JsonObject) {
    const input = validateToolArguments(tool, { id: 'search', type: 'toolCall', name: tool.name, arguments: args })
    const [block] = (await tool.execute('search', input, signal)).content
    assert.equal(block.type, 'text')
    return JSON.parse(block.text)
  }
  return { search, allowed, tools, signal, store }
}

test('DeepSeek 网页搜索、文搜图和图搜图共用搜索接口，保留图片链接与图文顺序', async t => {
  const { search } = await searchTool(t)
  const match = {
    url: 'https://example.org/page',
    image: { url, thumbnail_url: null, image_alt: '猫' },
    content: [{ type: 'text', text: '猫' }, { type: 'image', img_url: url, img_alt: '猫' }],
  }
  const requests: JsonObject[] = []
  t.mock.method(globalThis, 'fetch', async (endpoint: string, options: RequestInit) => {
    assert.equal(endpoint, 'https://search.test/v1/tools/search')
    assert.equal(options.method, 'POST')
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-search')
    const body = JSON.parse(String(options.body))
    requests.push(body)
    return Response.json({ type: body.type ?? 'text', results: body.need_content ? [match] : [] })
  })
  const web = { query: '猫 site:example.org' }
  const text = { type: 'text_to_image', query: '猫', ori_question: '🐈'.repeat(10_000), count: 5, localization: '127.0.0.1', need_content: true }
  const remote = { type: 'image_to_image', image: { url, region: { x_min: 0.2, y_max: 0.9 } }, query: '同款' }
  const inline = { type: 'image_to_image', image: { base64 } }
  assert.equal((await search(web)).type, 'text')
  assert.deepEqual((await search(text)).results, [match])
  assert.equal((await search(remote)).type, 'image_to_image')
  assert.deepEqual((await search(inline)).results, [])
  assert.deepEqual(requests, [web, text, remote, inline])
})

test('DeepSeek 拒绝缺少搜索条件、冲突图片来源、无效地址、编码和裁剪范围', async t => {
  const { search } = await searchTool(t)
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const invalidArgs: JsonObject[] = [
    {}, { query: '猫', image: { url } }, { type: 'text', query: '猫'.repeat(10_001) },
    { type: 'text_to_image', query: ' ' }, { type: 'text_to_image', query: '猫', image: { url } },
    { type: 'image_to_image', query: '猫' }, { type: 'image_to_image', query: ' ', image: { url } },
  ]
  const invalidImages: JsonObject[] = [
    {}, { url, base64 }, { url, source: 'a.png' }, { url: 'file:///a.png' }, { url: 'https://user:pass@images.test/a' },
    { ref, url }, { ref, source: { ref } }, { ref, base64 }, { url, index: 2 }, { source: { ref }, quoted: false },
    { ref, index: 0 }, { ref: 'bad' }, { ref, unexpected: 1 },
    { url: url + 'a'.repeat(8192) }, { base64: 'data:image/gif;base64,' + base64 }, { base64: '!!!!' },
    { url, region: { x_max: 0 } }, { url, region: { y_min: 0.5, y_max: 0.5 } }, { url, region: { x_min: -1 } },
  ]
  for (const args of invalidArgs) await assert.rejects(search(args))
  for (const image of invalidImages) await assert.rejects(search({ type: 'image_to_image', image }))
  assert.equal(request.mock.callCount(), 0)
})

test('图搜图按会话读图权限解析 QQ 引用和工作区路径，只上传图片数据和裁剪区域', async t => {
  const { search, allowed } = await searchTool(t)
  const source = { ref, index: 2, quoted: true }
  const region = { x_max: 0.8 }
  const quoted = { type: 'image_to_image', image: { source, region } }
  const direct = { type: 'image_to_image', image: { ref, index: 1 } }
  const local = { type: 'image_to_image', image: { source: 'art/cat.jpg' } }
  const reads = t.mock.method(QQBridge.prototype, 'viewHistoryImage', async () => ({ type: 'image', mimeType: 'image/gif', data: base64 }))
  const requests: JsonObject[] = []
  const request = t.mock.method(globalThis, 'fetch', async (endpoint: URL | string, options: RequestInit) => {
    const body = JSON.parse(String(options.body))
    if (new URL(endpoint).pathname === '/circle-api/workspace/read') {
      assert.deepEqual(body, { source: scope, path: 'art/cat.jpg' })
      return Response.json({ data: '/9j/AA==' })
    }
    requests.push(body)
    return Response.json({ type: 'image_to_image', results: [] })
  })
  await assert.rejects(search(quoted), /QQ image access is disabled/)
  await assert.rejects(search(direct), /QQ image access is disabled/)
  await assert.rejects(search({ type: 'image_to_image', image: { source: ref } }), /QQ image access is disabled/)
  await assert.rejects(search(local), /Workspace image access is disabled/)
  allowed.add('mcp:qq/qq_view_image')
  allowed.add('mcp:workspace/workspace_read_image')
  await assert.rejects(search({ type: 'image_to_image', image: { source: '../file.png' } }))
  assert.equal(request.mock.callCount(), 0)
  await search(direct)
  await search({ type: 'image_to_image', image: { ...source, region } })
  await search(quoted)
  await search(local)
  assert.deepEqual(reads.mock.calls.map(call => call.arguments[0]), [{ ref, index: 1 }, source, source])
  assert.deepEqual(requests, [
    { type: 'image_to_image', image: { base64 } },
    { type: 'image_to_image', image: { base64, region } },
    { type: 'image_to_image', image: { base64, region } },
    { type: 'image_to_image', image: { base64: '/9j/AA==' } },
  ])
})

test('文搜图和图搜图逐张返回感知哈希，缩略图失败时尝试原图，损坏的图片保留引用', async t => {
  const { search } = await searchTool(t)
  const pixels = Buffer.from(Array.from({ length: 32 * 32 }, (_, i) => (i * 29 + Math.floor(i / 32) * 13) % 256))
  const source = sharp(pixels, { raw: { width: 32, height: 32, channels: 1 } })
  const png = await source.clone().png().toBuffer()
  const webp = await source.clone().webp({ lossless: true }).toBuffer()
  const rotated = await source.clone().rotate(90).jpeg().toBuffer()
  const files = new Map([[thumbnail, png], [original, webp], [original + '2', rotated]])
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (endpoint: string | URL, options: RequestInit) => {
    if (options.method === 'POST') return Response.json({ results: [
      { image: { thumbnail_url: thumbnail, url: original + 'unused' } },
      { image: { thumbnail_url: thumbnail + 'missing', url: original } },
      { image: { url: original + '2' } },
      { image: { thumbnail_url: thumbnail + 'bad', phash: 'invalid' } },
    ] })
    requests.push(String(endpoint))
    const data = files.get(String(endpoint))
    if (data) return new Response(new Uint8Array(data))
    if (String(endpoint).endsWith('missing')) return new Response(null, { status: 410 })
    return new Response(Buffer.from(base64, 'base64'))
  })
  const text = await search({ type: 'text_to_image', query: '猫' })
  const reverse = await search({ type: 'image_to_image', image: { url } })
  for (const { results } of [text, reverse]) {
    const [first, second, third, broken] = results
    assert.match(first.image.phash, /^[0-9a-f]{16}$/)
    assert.equal(second.image.phash, first.image.phash)
    assert.notEqual(second.image.ref, first.image.ref)
    assert.match(third.image.phash, /^[0-9a-f]{16}$/)
    assert.notEqual(third.image.phash, first.image.phash)
    assert.equal(broken.image.phash, undefined)
    assert.match(broken.image.ref, /^r_/)
  }
  assert.equal(text.results[0].image.phash, reverse.results[0].image.phash)
  assert.ok(!requests.includes(original + 'unused'))
})

test('搜索图片按需查看，跨模型轮次使用同一引用，按实际尺寸返回图片块', async t => {
  const { search, allowed, tools, signal } = await searchTool(t)
  const requests: string[] = []
  const match = { image: { url: original, thumbnail_url: thumbnail, originurl: url, image_alt: '猫' }, url: 'https://example.org/page' }
  let thumbnailStatus = 200
  t.mock.method(globalThis, 'fetch', async (endpoint: string | URL, options: RequestInit) => {
    if (options.method === 'POST') return Response.json({ type: 'text_to_image', results: [match] })
    requests.push(String(endpoint))
    assert.equal(options.redirect, 'error')
    assert.equal(new Headers(options.headers).has('authorization'), false)
    if (String(endpoint) === thumbnail) return new Response(Buffer.from(base64, 'base64'), { status: thumbnailStatus })
    return new Response(Buffer.from('/9j/AA==', 'base64'))
  })
  const { results } = await search({ type: 'text_to_image', query: '猫' })
  const imageRef = results[0].image.ref
  assert.match(imageRef, /^r_/)
  assert.equal(results[0].url, match.url)
  assert.equal(results[0].image.image_alt, '猫')
  assert.equal(results[0].image.originurl, undefined)
  assert.deepEqual(requests, [thumbnail, original])
  requests.length = 0
  assert.deepEqual((await tools(true)).map(tool => tool.name), ['deepseek_search'])
  allowed.add('mcp:deepseek/deepseek_view_image')
  assert.deepEqual((await tools(false)).map(tool => tool.name), ['deepseek_search'])
  const [, view] = await tools(true)
  assert.equal(view.name, 'deepseek_view_image')
  const input = validateToolArguments(view, { type: 'toolCall', id: 'view', name: view.name, arguments: { ref: imageRef } })
  const preview = await view.execute('view', input, signal)
  assert.deepEqual(preview.content[1], { type: 'image', data: base64, mimeType: 'image/gif' })
  const full = await view.execute('detail', { ...input, size: 'original' }, signal)
  assert.deepEqual(full.content[1], { type: 'image', data: '/9j/AA==', mimeType: 'image/jpeg' })
  thumbnailStatus = 410
  const fallback = await view.execute('retry', input, signal)
  assert.deepEqual(fallback.content[1], full.content[1])
  const [info] = fallback.content
  assert.equal(info.type, 'text')
  assert.equal(JSON.parse(info.text).size, 'original')
  assert.deepEqual(requests, [thumbnail, original, thumbnail, original])
})

test('查看和发送图片共用当前会话的临时链接，QQ 发送出错时只投递一次', async t => {
  const uploads: JsonObject[] = []
  let deliveries = 0
  const api = new QQApi({ appId: 'test', clientSecret: 'test' }, async (endpoint, init) => {
    const path = new URL(String(endpoint)).pathname
    if (path === '/app/getAppAccessToken') return Response.json({ access_token: 'test', expires_in: 600 })
    if (path.endsWith('/files')) {
      uploads.push(JSON.parse(String(init?.body)))
      if (uploads.length === 3) return Response.json({ code: 40093007 }, { status: 400 })
      return Response.json({ file_info: 'uploaded' })
    }
    assert.equal(path, '/v2/groups/group/messages')
    deliveries++
    if (deliveries === 2) return Response.json({ code: 40093007 }, { status: 400 })
    return Response.json({ id: 'sent' })
  })
  const { search, allowed, tools, signal, store } = await searchTool(t, api)
  const downloads: string[] = []
  const searches: JsonObject[] = []
  t.mock.method(globalThis, 'fetch', async (endpoint: string | URL, options: RequestInit) => {
    if (options.method === 'POST') {
      searches.push(JSON.parse(String(options.body)))
      return Response.json({ type: 'image_to_image', results: searches.length === 1 ? [
        { image: { url: original, thumbnail_url: thumbnail, originurl: url } },
        { image: { url: null, thumbnail_url: thumbnail } },
      ] : [] })
    }
    downloads.push(String(endpoint))
    return new Response(Buffer.from(base64, 'base64'))
  })
  const { results } = await search({ type: 'image_to_image', image: { url } })
  downloads.length = 0
  const source = results[0].image.ref
  allowed.add('mcp:qq/qq_send_image')
  allowed.add('mcp:deepseek/deepseek_view_image')
  for (const other of [{ ...scope, target: 'other' }, { ...scope, kind: 'private' as const }, { ...scope, appId: 'other' }]) {
    const [send, , view] = await tools(true, other)
    await assert.rejects(view.execute('view', { ref: source }, signal), /not found in this conversation/)
    await assert.rejects(send.execute('send', { type: 'image', source }, signal), /not found in this conversation/)
  }
  assert.equal(uploads.length, 0)
  const [send] = await tools(false)
  const [receipt] = (await send.execute('first', { type: 'image', source }, signal)).content
  assert.equal(receipt.type, 'text')
  const sentRef = JSON.parse(receipt.text).ref
  const incoming = store.save(scope, {
    id: 'reply', conversation: scope.target, sender: 'user', nickname: 'user', timestamp: '', text: '',
    images: [{ url: original, label: 'incoming' }],
  }, 'received', { message_reference: { message_id: 'sent' } })
  allowed.add('mcp:qq/qq_view_image')
  const view = (await tools(true)).find(tool => tool.name === 'qq_view_image')!
  for (const args of [{ ref: sentRef }, { ref: incoming.ref, quoted: true }]) {
    const result = await view.execute('read', args, signal)
    assert.deepEqual(result.content[1], { type: 'image', data: base64, mimeType: 'image/gif' })
  }
  await assert.rejects(view.execute('incoming', { ref: incoming.ref }, signal), /Could not read image/)
  await search({ type: 'image_to_image', image: { source: sentRef } })
  await search({ type: 'image_to_image', image: { ref: sentRef, index: 1 } })
  assert.deepEqual(searches.slice(1), Array(2).fill({ type: 'image_to_image', image: { base64 } }))
  assert.deepEqual(downloads, Array(4).fill(original))
  await assert.rejects(send.execute('second', { type: 'image', source: results[1].image.ref }, signal), /message delivery failed.*40093007/)
  await assert.rejects(send.execute('third', { type: 'image', source }, signal), /media upload failed.*40093007/)
  assert.deepEqual(uploads, [original, thumbnail, original].map(url => ({ file_type: 1, url, srv_send_msg: false })))
  assert.equal(deliveries, 2)
})

test('搜索看图拒绝任意地址、过期引用、不支持的内容和超限图片', async t => {
  const { search, allowed, tools, signal } = await searchTool(t)
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now)
  const invalid = [null, url, 'http://search-image.deepseeksvc.com/a', 'https://user@search-image.deepseeksvc.com/a',
    'https://search-image.deepseeksvc.com:123/a', 'https://search-image.deepseeksvc.com.example.org/a']
  let response = new Response('<html>bad image</html>', { headers: { 'content-type': 'image/png' } })
  const request = t.mock.method(globalThis, 'fetch', async (_endpoint: string, options: RequestInit) => {
    if (options.method !== 'POST') return response
    return Response.json({ type: 'text_to_image', results: [...invalid, original].map(url => ({ image: { url, originurl: original } })) })
  })
  allowed.add('mcp:deepseek/deepseek_view_image')
  const [, view] = await tools(true)
  const { results } = await search({ type: 'text_to_image', query: '猫' })
  for (const item of results.slice(0, -1)) assert.equal(item.image.ref, undefined)
  const input = { ref: results.at(-1).image.ref }
  await assert.rejects(view.execute('url', { ref: original }, signal))
  await assert.rejects(view.execute('unsafe', { ...input, url }, signal))
  assert.equal(request.mock.callCount(), 2)
  await assert.rejects(view.execute('html', input, signal), /Cannot read/)
  response = new Response(Buffer.from(base64, 'base64'), { headers: { 'content-length': '5242881' } })
  await assert.rejects(view.execute('large', input, signal), /Cannot read/)
  clock.mock.mockImplementation(() => now + 7 * 24 * 60 * 60 * 1000)
  await assert.rejects(view.execute('expired', input, signal), /expired/)
  await search({ type: 'text_to_image', query: '猫' })
  await assert.rejects(view.execute('removed', input, signal), /not found in this conversation/)
  assert.equal(request.mock.callCount(), 6)
})
