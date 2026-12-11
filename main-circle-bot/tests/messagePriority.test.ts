import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
const scope = { appId: 'app', kind: 'private' as const, target: 'user' }

test('events use one FIFO scheduler without overlapping model work', async () => {
  const agent = new GroupAgent()
  const entered = gate(), finish = gate()
  const order: string[] = []
  const first = agent.enqueue(scope, { text: 'first' }, async () => { order.push('first'); entered.resolve(); await finish.promise; return [] })
  await entered.promise
  const second = agent.enqueue(scope, { text: 'second' }, async history => { order.push('second'); assert.equal(history.at(-1)?.text, 'second'); return [] })
  assert.deepEqual(order, ['first'])
  finish.resolve()
  await Promise.all([first, second])
  assert.deepEqual(order, ['first', 'second'])
})

test('/new cancels current work immediately and isolates the new context', async () => {
  const agent = new GroupAgent(), entered = gate()
  const first = agent.enqueue(scope, { text: 'old' }, async (_history, signal) => { entered.resolve(); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); return [] })
  await entered.promise
  await agent.command(scope, async () => [], true)
  await first
  assert.deepEqual(agent.context(scope), [])
})

test('/stop retains context and discards pending old work', async () => {
  const agent = new GroupAgent(), entered = gate()
  const first = agent.enqueue(scope, { text: 'keep' }, async (_history, signal) => { entered.resolve(); await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })); return [] })
  await entered.promise
  let oldRan = false
  const pending = agent.enqueue(scope, { text: 'discard' }, async () => { oldRan = true; return [] })
  agent.cancel(scope, false)
  await Promise.all([first, pending])
  assert.equal(oldRan, false)
  assert.deepEqual(agent.context(scope).map(entry => entry.text), ['keep'])
})
