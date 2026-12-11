import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { ModelContextStore } from '../server/storage/ModelContextStore.js'
import { GroupAgent } from '../server/custom-agent/GroupAgent.js'
import type { Message } from '@earendil-works/pi-ai'

test('QQ and other MCP calls remain ordinary paired model messages after restore', async () => {
  const db = new DatabaseSync(':memory:')
  const store = new ModelContextStore(db)
  const scope = { appId: 'app', kind: 'private' as const, target: 'user' }
  const agent = new GroupAgent(undefined, store)
  const messages: Message[] = [
    { role: 'assistant', content: [{ type: 'toolCall', id: 'qq-call', name: 'qq_send', arguments: { text: 'hello' } }], api: 'openai-completions', provider: 'openai', model: 'test', stopReason: 'toolUse', timestamp: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
    { role: 'toolResult', toolCallId: 'qq-call', toolName: 'qq_send', content: [{ type: 'text', text: '{"ok":true}' }], isError: false, timestamp: 2 },
  ]
  await agent.enqueue(scope, { text: 'hi' }, async (_history, _signal, _count, run) => { if (!_history.some(entry => entry.message)) run.append(messages); return [] })
  const restored = new GroupAgent(undefined, store)
  restored.restore(scope, [])
  assert.deepEqual(restored.context(scope).flatMap(entry => entry.message ? [entry.message] : []), messages)
  assert.equal(restored.context(scope).some(entry => entry.text === 'hello'), false)
  restored.cancel(scope, false)
  assert.equal(store.read(scope)?.length, 3)
  restored.cancel(scope)
  assert.deepEqual(store.read(scope), [])
  db.close()
})
