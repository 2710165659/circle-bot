import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contextPage } from '../server/custom-agent/trajectoryContext.js'
import { contextImage } from '../server/custom-agent/contextImages.js'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { generateReply } from '../server/custom-agent/generateReply.js'
import type { Message } from '@earendil-works/pi-ai'

test('Claude 和 Gemini 分段接收提示词，定时发送回执保留在用户消息之后', async t => {
  const requests: { system?: { text: string }[]; systemInstruction?: { parts: { text: string }[] }; messages?: unknown[]; contents?: unknown[] }[] = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push(JSON.parse(Buffer.concat(chunks).toString()))
    response.writeHead(400).end('{}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const receipt = JSON.stringify({ event: 'scheduled_message_sent', text: '提醒' })
  const history = [{ role: 'user', text: '设置提醒', timestamp: 1 }, { role: 'system', text: receipt, timestamp: 2 }] as const
  const options = { prompt: '基础\n\n角色', instructions: '工具与回复', memory: '{"event":"global_memory","memories":[]}' }
  for (const protocol of ['anthropic-messages', 'google-generative-ai'] as const) {
    await assert.rejects(generateReply({
      id: 'mock', name: 'mock', protocol, baseUrl: `http://127.0.0.1:${address.port}`, model: 'mock',
      apiKey: 'test', maxTokens: 1000, maxContext: 10000, reasoning: 'off', timeoutSeconds: 5,
    }, history, new AbortController().signal, options))
    const body = requests.at(-1)!
    const blocks = protocol === 'anthropic-messages' ? body.system : body.systemInstruction?.parts
    assert.deepEqual(blocks?.map(block => block.text), [options.prompt, options.instructions, options.memory])
    const messages = body.messages ?? body.contents
    assert.match(JSON.stringify(messages?.[0]), /设置提醒/)
    assert.match(JSON.stringify(messages?.[1]), /scheduled_message_sent/)
  }
})

test('QQ and other MCP calls remain ordinary paired model messages after restore', async t => {
  const db = new DatabaseSync(':memory:')
  const directory = await mkdtemp(join(tmpdir(), 'circle-history-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new ModelContextStore(db, directory)
  const scope = { appId: 'app', kind: 'private' as const, target: 'user' }
  const agent = new GroupAgent(undefined, store)
  const messages: Message[] = [
    { role: 'assistant', content: [{ type: 'toolCall', id: 'qq-call', name: 'qq_send', arguments: { text: 'hello' } }], api: 'openai-completions', provider: 'openai', model: 'test', stopReason: 'toolUse', timestamp: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
    { role: 'toolResult', toolCallId: 'qq-call', toolName: 'qq_send', content: [{ type: 'text', text: '{"ok":true}' }], isError: false, timestamp: 2 },
  ]
  await agent.enqueue(scope, { text: 'hi' }, async (_history, _signal, _count, run) => { if (!_history.some(entry => entry.message)) run.append(messages); return [] })
  const restored = new GroupAgent(undefined, store)
  assert.deepEqual(restored.context(scope).flatMap(entry => entry.message ? [entry.message] : []), messages)
  assert.equal(restored.context(scope).some(entry => entry.text === 'hello'), false)
  restored.cancel(scope, false)
  assert.equal(store.read(scope)?.length, 3)
  assert.deepEqual(await readdir(directory), [])
  const prior = store.read(scope)
  restored.reset()
  restored.cancel(scope)
  assert.deepEqual(store.read(scope), [])
  const files = await readdir(directory)
  assert.equal(files.length, 1)
  const snapshot = JSON.parse(await readFile(join(directory, files[0]), 'utf8'))
  assert.equal(snapshot.reason, 'new')
  assert.deepEqual(snapshot.scope, scope)
  assert.deepEqual(snapshot.entries, prior)
  const blocked = join(directory, 'file')
  await writeFile(blocked, 'occupied')
  store.write(scope, prior!)
  const failing = new GroupAgent(undefined, new ModelContextStore(db, blocked))
  await assert.rejects(failing.command(scope, async () => [], true))
  assert.deepEqual(failing.context(scope), prior)
  assert.deepEqual(store.read(scope), prior)
  db.close()
})

test('模型上下文分页保留原始下标，工具和完整 JSON 按需读取', () => {
  const entries = Array.from({ length: 46 }, (_, index) => ({ role: 'user' as const, text: `entry ${index}`, timestamp: index }))
  const context = [{ role: 'system' as const, contextPrompt: true, text: '', timestamp: 1,
    message: { role: 'system' as const, timestamp: 1, content: 'prompt', toolsAdded: [{ name: 'qq_send', description: 'send', parameters: {} }] } }, ...entries]
  const latest = contextPage(context, 'messages')
  assert.equal(latest.before, 27)
  assert.equal(latest.toolCount, 1)
  assert.equal(latest.entries.length, 20)
  context.push({ role: 'user', text: 'new', timestamp: 47 })
  const middle = contextPage(context, 'messages', latest.before)
  const oldest = contextPage(context, 'messages', middle.before)
  assert.equal(middle.before, 7)
  assert.equal(oldest.before, undefined)
  assert.deepEqual([...oldest.entries, ...middle.entries, ...latest.entries].map(item => item.index), Array.from({ length: 47 }, (_, index) => index))
  assert.equal(contextPage(context, 'tools').entries.length, 1)
  assert.equal(contextPage(context, 'raw').entries.length, 48)
  assert.notEqual(contextPage([], 'messages').contextId, latest.contextId)
})

test('上下文列表只返回图片编号，按实际模型输入、工具结果和后台事件分别取图', () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, ...Array(8192).fill(42)])
  const image = { type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' }
  const jpeg = { type: 'image' as const, data: '/9j/AA==', mimeType: 'image/jpeg' }
  const search: Message = {
    role: 'assistant', api: 'openai-completions', provider: 'openai', model: 'test', stopReason: 'toolUse', timestamp: 5,
    content: [{ type: 'toolCall', id: 'search', name: 'deepseek_search', arguments: { type: 'image_to_image', image: { base64: image.data } } }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  }
  const context = [
    { role: 'user' as const, timestamp: 1, text: 'original', modelInput: { role: 'user' as const, content: [{ type: 'text' as const, text: 'seen' }, image, jpeg], timestamp: 1 } },
    { role: 'assistant' as const, timestamp: 2, text: '', message: { role: 'toolResult' as const, content: [image], toolCallId: 'id', toolName: 'workspace', isError: false, timestamp: 2 } },
    { role: 'system' as const, timestamp: 3, text: JSON.stringify({ event: 'tool_task_completed', result: [image] }) },
    { role: 'user' as const, timestamp: 4, text: 'data:image/png;base64,' + image.data },
    { role: 'assistant' as const, timestamp: 5, text: '', message: search },
  ]
  const original = structuredClone(context)
  for (const view of ['messages', 'raw'] as const) {
    const page = contextPage(context, view)
    assert.ok(JSON.stringify(page).length < 2500)
    assert.equal(JSON.stringify(page).includes(image.data), false)
    assert.match(page.entries[0].preview, /seen/)
    assert.deepEqual(page.entries.map(entry => entry.images?.length), [2, 1, 1, 1, 1])
    for (const entry of page.entries) {
      const id = entry.images![0]
      assert.deepEqual(contextImage(context[entry.index], id), { data: png, type: 'image/png' })
      assert.equal(contextImage({ role: 'user', timestamp: 5, text: 'changed' }, id), undefined)
    }
    assert.equal(contextImage(context[0], page.entries[0].images![1])?.type, 'image/jpeg')
  }
  assert.deepEqual(context, original)
})
