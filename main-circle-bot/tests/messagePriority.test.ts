import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import { RequestPriority } from '../server/custom-agent/RequestPriority.js'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
const scope = { appId: 'app', kind: 'private' as const, target: 'user' }

test('user interruption requests model before a slow tool returns and continuation sees new conversation', async () => {
  const agent = new GroupAgent()
  const toolStarted = deferred()
  const toolResult = deferred()
  const userRequested = deferred()
  const userFinished = deferred()
  const order: string[] = []
  const original = agent.enqueue(scope, { text: 'original' }, async (_history, signal, _count, run) => {
    const release = await run.acquire(signal)
    order.push('original-model')
    release()
    toolStarted.resolve()
    await toolResult.promise
    const releaseResult = await run.acquire(signal)
    const updates = run.updates()
    assert.ok(updates.some(entry => entry.text === 'interruption'))
    assert.ok(updates.some(entry => entry.text === 'reply-to-user'))
    order.push('tool-result-model')
    releaseResult()
    return []
  })
  await toolStarted.promise
  assert.equal(agent.isRunning(scope), true)
  const interruption = agent.enqueue(scope, { text: 'interruption' }, async (history, signal, _count, run) => {
    assert.ok(history.some(entry => entry.text === 'original'))
    const release = await run.acquire(signal)
    order.push('interruption-model')
    userRequested.resolve()
    await userFinished.promise
    release()
    return [{ ref: 'sent', text: 'reply-to-user' }]
  })
  await userRequested.promise
  assert.deepEqual(order, ['original-model', 'interruption-model'])
  toolResult.resolve()
  userFinished.resolve()
  await Promise.all([original, interruption])
  assert.deepEqual(order, ['original-model', 'interruption-model', 'tool-result-model'])
  assert.equal(agent.isRunning(scope), false)
})

test('priority queue serves user requests ahead of waiting tool continuations and removes aborted requests', async () => {
  const queue = new RequestPriority()
  const signal = new AbortController().signal
  const release = await queue.acquire(0, signal)
  const order: string[] = []
  const continuation = queue.acquire(0, signal).then(done => { order.push('tool'); done() })
  const user = queue.acquire(1, signal).then(done => { order.push('user'); done() })
  const controller = new AbortController()
  const cancelled = queue.acquire(1, controller.signal)
  controller.abort(new Error('cancelled'))
  await assert.rejects(cancelled, /cancelled/)
  release()
  await Promise.all([continuation, user])
  assert.deepEqual(order, ['user', 'tool'])
})

test('reset prevents a late tool completion from restoring cleared context', async () => {
  const agent = new GroupAgent()
  const started = deferred()
  const result = deferred()
  const work = agent.enqueue(scope, { text: 'old' }, async () => { started.resolve(); await result.promise; return [{ ref: 'old', text: 'stale' }] })
  await started.promise
  agent.reset()
  result.resolve()
  await work
  assert.deepEqual(agent.context(scope), [])
})

test('/new immediately aborts active work and clears queued requests only for its conversation', async () => {
  const agent = new GroupAgent()
  const started = deferred()
  const cancelled = deferred()
  const unrelated = { ...scope, target: 'another-user' }
  let late = false
  const old = agent.enqueue(scope, { text: 'old' }, async (_history, signal) => {
    started.resolve()
    await new Promise<void>(resolve => signal.addEventListener('abort', () => { cancelled.resolve(); resolve() }, { once: true }))
    late = signal.aborted
    return [{ ref: 'stale', text: 'must not appear' }]
  })
  await started.promise
  agent.restore(unrelated, [{ role: 'user', text: 'other', timestamp: Date.now() }])
  await agent.command(scope, async () => [], true)
  await cancelled.promise
  await old
  assert.equal(late, true)
  assert.deepEqual(agent.context(scope), [])
  assert.equal(agent.context(unrelated)[0].text, 'other')
  await agent.enqueue(scope, { text: 'fresh' }, async () => [])
  assert.equal(agent.context(scope)[0].text, 'fresh')
})

test('/stop aborts work, preserves context and allows fresh requests without late results', async () => {
  const agent = new GroupAgent()
  const started = deferred()
  const finished = deferred()
  const active = agent.enqueue(scope, { text: 'keep me' }, async (_history, signal) => {
    started.resolve()
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    finished.resolve()
    return [{ ref: 'late', text: 'discard me' }]
  })
  await started.promise
  agent.cancel(scope, false)
  await finished.promise
  await active
  assert.deepEqual(agent.context(scope).map(entry => entry.text), ['keep me'])
  assert.equal(agent.isRunning(scope), false)
  await agent.enqueue(scope, { text: 'continue' }, async history => {
    assert.deepEqual(history.map(entry => entry.text), ['keep me', 'continue'])
    return []
  })
})
