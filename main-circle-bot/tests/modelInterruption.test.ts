import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createServer } from 'node:http'
import { generateReply } from '../server/custom-agent/generateReply.js'
import { runtimePrompt } from '../server/custom-agent/runtimePrompt.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import type { AISettings } from '../server/custom-agent/AIConfig.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ImageContent } from '@earendil-works/pi-ai'

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

async function setupModel(t: TestContext, image?: ImageContent) {
  const firstRequest = gate(), allowToolCall = gate()
  const toolStarted = gate(), toolDone = gate(), completionHandled = gate()
  const requests: any[] = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    requests.push(body)
    const first = requests.length === 1
    if (first) {
      firstRequest.resolve()
      await allowToolCall.promise
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const delta = first ? { role: 'assistant', tool_calls: [{ index: 0, id: 'slow-call', type: 'function', function: { name: 'slow_tool', arguments: '{}' } }] } : { role: 'assistant', content: 'finished' }
    res.write(`data: ${JSON.stringify({ id: 'response', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ id: 'response', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: {}, finish_reason: first ? 'tool_calls' : 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { allowToolCall.resolve(); toolDone.resolve(); server.closeAllConnections(); server.close() })
  const settings: AISettings = { id: 'test', protocol: 'openai-completions', baseUrl: `http://127.0.0.1:${(server.address() as any).port}/v1`, model: 'test-model', name: 'test', apiKey: 'test', maxTokens: 1000, maxContext: 10000, reasoning: 'off', timeoutSeconds: 10, multimodal: !!image }
  const tools: AgentTool[] = [{ name: 'slow_tool', label: 'slow', description: 'slow tool', parameters: { type: 'object', properties: {} }, execute: async () => {
    toolStarted.resolve()
    await toolDone.promise
    return { content: [{ type: 'text', text: 'slow-result' }, ...(image ? [image] : [])], details: undefined }
  } }]
  const agent = new GroupAgent()
  const scope = { appId: 'app', kind: 'private' as const, target: 'user' }
  const run = (text: string) => agent.enqueue(scope, { text }, async (history, signal, count, control) => {
    await generateReply(settings, history, signal, {
      prompt: '角色设定', instructions: runtimePrompt(scope.kind), tools: async () => tools, newInputCount: count, run: control,
    })
    if (history.at(-1)?.role === 'system') completionHandled.resolve()
    return []
  })
  return { agent, scope, run, requests, firstRequest, allowToolCall, toolStarted, toolDone, completionHandled }
}

test('看图时收到插话，后台完成事件把图片作为多模态内容交给模型', { timeout: 15000 }, async t => {
  const image = { type: 'image' as const, data: '/9j/AA==', mimeType: 'image/jpeg' }
  const { agent, run, requests, allowToolCall, toolStarted, toolDone, completionHandled } = await setupModel(t, image)
  allowToolCall.resolve()
  const original = run('看图')
  await toolStarted.promise
  await run('插话')
  toolDone.resolve()
  await Promise.all([original, completionHandled.promise])
  assert.equal(agent.error, null)
  const [event, attachment] = requests.at(-1).messages.at(-1).content
  assert.match(event.text, /tool_task_completed/)
  assert.match(event.text, /slow-call/)
  assert.equal(event.text.includes(image.data), false)
  assert.deepEqual(attachment, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + image.data } })
})

test('the next request pairs a running tool result with its call before both queued messages', { timeout: 15000 }, async t => {
  const { agent, run, requests, firstRequest, allowToolCall, toolDone, completionHandled } = await setupModel(t)
  const original = run('original')
  await firstRequest.promise
  const second = run('second')
  const third = run('third')
  allowToolCall.resolve()
  await Promise.all([original, second, third])
  assert.equal(agent.error, null)
  assert.equal(requests.length, 2)
  const messages = requests[1].messages
  assert.deepEqual(messages.map((message: { role: string }) => message.role), ['system', 'system', 'user', 'assistant', 'tool', 'user', 'user'])
  assert.equal(messages[0].content, '角色设定')
  assert.equal(messages[1].content, runtimePrompt('private'))
  assert.equal(messages[3].tool_calls[0].id, 'slow-call')
  assert.equal(messages[4].tool_call_id, 'slow-call')
  const receipt = JSON.parse(messages[4].content)
  assert.equal(receipt.status, 'running')
  assert.deepEqual([messages[5].content, messages[6].content], ['second', 'third'])
  toolDone.resolve()
  await completionHandled.promise
  assert.equal(requests.length, 3)
  const completion = requests[2].messages.at(-1)
  assert.equal(completion.role, 'system')
  assert.equal(JSON.parse(completion.content).taskId, receipt.taskId)
  assert.equal(requests[2].messages.filter((message: { role: string }) => message.role === 'tool').length, 1)
})

test('full model loop handles interruption while tool is unresolved, then requests with tool result', { timeout: 15000 }, async t => {
  const { agent, scope, run, requests, allowToolCall, toolStarted, toolDone, completionHandled } = await setupModel(t)
  allowToolCall.resolve()
  const original = run('original')
  await toolStarted.promise
  const prompt = agent.context(scope)[1].message
  assert.ok(prompt?.role === 'system')
  assert.deepEqual(prompt.toolsAdded?.map(tool => tool.name), ['slow_tool'])
  await run('interruption: 用户插话，应当优先回复用户')
  assert.equal(requests.length, 2)
  assert.ok(requests[1].messages.some((message: any) => message.role === 'tool' && message.content.includes('running')))
  toolDone.resolve()
  await Promise.all([original, completionHandled.promise])
  assert.equal(requests.length, 3)
  const completion = requests[2].messages.at(-1)
  assert.equal(completion.role, 'system')
  assert.equal(JSON.parse(completion.content).status, 'completed')
  assert.equal(JSON.parse(completion.content).result, 'slow-result')
  assert.ok(!requests[2].messages[0].content.includes('slow-result'))
  assert.ok(requests[2].messages.some((message: any) => typeof message.content === 'string' && message.content.includes('interruption')))
  assert.equal(agent.error, null)
  await run('next question')
  const next = requests.at(-1)
  assert.ok(next.messages.some((message: any) => message.role === 'assistant' && message.tool_calls?.some((call: any) => call.function.name === 'slow_tool')))
  assert.ok(next.messages.some((message: any) => message.role === 'tool' && message.tool_call_id === 'slow-call'))
})
