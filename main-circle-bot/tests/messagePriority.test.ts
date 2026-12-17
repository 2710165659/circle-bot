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

test('five messages queued during generation share the next request and keep their own metadata', async () => {
  const agent = new GroupAgent()
  const finish = gate()
  const first = agent.enqueue(scope, { text: 'first' }, async () => {
    await finish.promise
    return []
  })
  const messages = Array.from({ length: 5 }, (_, index) => ({
    text: `message ${index}`, ref: `ref-${index}`, imageUrls: [`https://example.org/${index}.png`]
  }))
  const requests: { ref: string; count: number }[] = []
  const pending = messages.map(message => agent.enqueue(scope, message, async (_history, _signal, count) => {
    requests.push({ ref: message.ref, count })
    return []
  }))
  finish.resolve()
  await Promise.all([first, ...pending])
  assert.deepEqual(requests, [{ ref: 'ref-4', count: 5 }])
  assert.deepEqual(agent.context(scope).slice(1).map(({ text, ref, imageUrls }) => ({ text, ref, imageUrls })), messages)
})

test('commands and system events keep their position between queued user batches', async () => {
  const agent = new GroupAgent()
  const finish = gate()
  const first = agent.enqueue(scope, { text: 'first' }, async () => {
    await finish.promise
    return []
  })
  const turns: string[][] = []
  const enqueue = (text: string, role: 'user' | 'system' = 'user') =>
    agent.enqueue(scope, { text }, async (history, _signal, count) => {
      turns.push(history.slice(-count).map(entry => entry.text))
      return []
    }, role)
  const pending = [
    enqueue('a'), enqueue('b'), enqueue('completed', 'system'), enqueue('c'),
    agent.command(scope, async history => {
      turns.push(['command'])
      return history
    }),
    enqueue('d'), enqueue('e')
  ]
  finish.resolve()
  await Promise.all([first, ...pending])
  assert.deepEqual(turns, [['a', 'b'], ['completed'], ['c'], ['command'], ['d', 'e']])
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
