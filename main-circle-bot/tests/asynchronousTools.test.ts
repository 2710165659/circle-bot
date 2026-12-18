import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asynchronousTools } from '../server/custom-agent/asynchronousTools.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ConversationRun } from '../server/custom-agent/ConversationRun.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { runtimePrompt } from '../server/custom-agent/runtimePrompt.js'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { MCPRuntime } from '../server/mcps/qqbot-mcp-bridge/MCPRuntime.js'
import type { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import type { ConversationScope } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

test('QQ delivery tools wait for actual results despite incoming events', async () => {
  for (const name of ['qq_send', 'qq_send_image', 'qq_send_file']) {
    const result = gate()
    let background = false
    const tool: AgentTool = { name, label: name, description: 'delivery', parameters: {}, execute: async () => { await result.promise; return { content: [{ type: 'text', text: 'delivered' }], details: undefined } } }
    const control = { interrupt: Promise.resolve(), background: () => { background = true } } as unknown as ConversationRun
    const selected = asynchronousTools([tool], control)[0]
    let ended = false
    const execution = selected.execute('call', {}, new AbortController().signal).then(value => { ended = true; return value })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(ended, false)
    assert.equal(background, false)
    result.resolve()
    assert.equal((await execution).content[0].type, 'text')
    assert.equal(ended, true)
  }
})

test('a system completion event can detach a running ordinary tool', async () => {
  const result = gate(), incoming = gate()
  let task: Promise<unknown> | undefined
  const tool: AgentTool = { name: 'dsh_status', label: 'status', description: 'status', parameters: {}, execute: async () => { await result.promise; return { content: [{ type: 'text', text: 'final' }], details: undefined } } }
  const control = { interrupt: incoming.promise, background: (value: Promise<unknown>) => { task = value; return 'task-call' } } as unknown as ConversationRun
  const execution = asynchronousTools([tool], control)[0].execute('task-call', {}, new AbortController().signal)
  incoming.resolve()
  const acknowledgement = await execution
  assert.equal(JSON.parse((acknowledgement.content[0] as { text: string }).text).status, 'running')
  assert.equal(JSON.parse((acknowledgement.content[0] as { text: string }).text).taskId, 'task-call')
  assert.match(JSON.parse((acknowledgement.content[0] as { text: string }).text).time, /\+08:00$/)
  assert.ok(task)
  result.resolve()
  assert.deepEqual(await task, { content: [{ type: 'text', text: 'final' }], details: undefined })
})

const scope = { appId: 'app', kind: 'private' as const, target: 'user' }

async function queryTask(agent: GroupAgent, source: ConversationScope, args: object) {
  let result
  await agent.enqueue(source, { text: '进度' }, async (_history, signal, _count, run) => {
    const bridge = { permission: { scope: source, check() {} }, definitions: () => [] } as unknown as QQBridge
    const runtime = new MCPRuntime(new MCPConfig().entries, bridge, key => key === 'mcp:workspace/workspace_task', false, undefined, undefined, undefined, run.tasks)
    try {
      const [tool] = asynchronousTools(await runtime.tools(signal), run)
      const reply = await tool.execute('query', args, signal)
      const [block] = reply.content
      if (block.type === 'text') result = JSON.parse(block.text)
    } finally { await runtime.close() }
    return []
  })
  assert.equal(agent.error, null)
  assert.ok(result)
  return result
}

for (const failed of [false, true]) {
  test(`workspace_task isolates running calls and reports ${failed ? 'failure' : 'success'} before notification`, { timeout: 5000 }, async () => {
    const started = gate(), done = gate(), notified = gate()
    const agent = new GroupAgent()
    const tool: AgentTool = {
      name: 'image_generate', label: 'image', description: 'image', parameters: {},
      execute: async () => {
        started.resolve()
        await done.promise
        if (failed) throw new Error(JSON.stringify({ result: 'HTTP 503' }))
        return { content: [{ type: 'text', text: JSON.stringify({ path: 'art/cat.png' }) }], details: undefined }
      }
    }
    const original = agent.enqueue(scope, { text: '画猫' }, async (history, signal, _count, run) => {
      if (history.at(-1)?.role === 'system') {
        notified.resolve()
        return []
      }
      await asynchronousTools([tool], run)[0].execute('image-id', {}, signal)
      return []
    })
    await started.promise
    const pending = await queryTask(agent, scope, {})
    await original
    assert.equal(pending.tasks.length, 1)
    assert.equal(pending.tasks[0].status, 'running')
    assert.match(pending.time, /\+08:00$/)
    assert.match(pending.tasks[0].startedAt, /\+08:00$/)
    const taskId = pending.tasks[0].taskId
    assert.equal(taskId, 'image-id')
    assert.equal((await queryTask(agent, { ...scope, kind: 'group' }, { taskId })).status, 'not_found')
    assert.equal((await queryTask(agent, { ...scope, appId: 'another' }, { taskId })).status, 'not_found')
    assert.equal((await queryTask(agent, { ...scope, target: 'another' }, { taskId })).status, 'not_found')
    done.resolve()
    await notified.promise
    const events = agent.context(scope).filter(entry => entry.role === 'system')
    assert.equal(events.length, 1)
    const event = JSON.parse(events[0].text)
    assert.equal(event.taskId, taskId)
    assert.equal(event.completed, true)
    assert.equal(event.startedAt, pending.tasks[0].startedAt)
    assert.match(event.finishedAt, /\+08:00$/)
    assert.equal(event.time, event.finishedAt)
    assert.equal(event.status, failed ? 'error' : 'completed')
    assert.equal(event.instruction, undefined)
    assert.match(runtimePrompt(scope.kind), failed ? /qq_send to report/ : /qq_send_image with the returned path/)
    assert.deepEqual((await queryTask(agent, scope, {})).tasks, [])
    const final = await queryTask(agent, scope, { taskId })
    assert.equal(final.status, event.status)
    if (failed) assert.equal(final.error, 'HTTP 503')
    else assert.equal(final.path, 'art/cat.png')
    agent.cancel(scope)
    assert.equal((await queryTask(agent, scope, { taskId })).status, 'not_found')
  })
}
