import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asynchronousTools } from '../server/custom-agent/asynchronousTools.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ConversationRun } from '../server/custom-agent/ConversationRun.js'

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
  const control = { interrupt: incoming.promise, background: (value: Promise<unknown>) => { task = value } } as unknown as ConversationRun
  const execution = asynchronousTools([tool], control)[0].execute('task-call', {}, new AbortController().signal)
  incoming.resolve()
  const acknowledgement = await execution
  assert.equal(JSON.parse((acknowledgement.content[0] as { text: string }).text).status, 'running')
  assert.ok(task)
  result.resolve()
  assert.deepEqual(await task, { content: [{ type: 'text', text: 'final' }], details: undefined })
})
