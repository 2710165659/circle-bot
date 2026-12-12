import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ModelStore } from '../store.js'
import { createModelRuntime } from '../runtime.js'
import { createSessionTools } from '../../dsh-plugin-mcp-server/session.js'
import { tmpdir } from 'node:os'

test('MCP admission reapplies saved default and workspace override to a retained agent', async () => {
  const store = new ModelStore(tmpdir(), tmpdir())
  store.models = [{ id: 'a', model: 'first', reasoning: 'off' }, { id: 'b', model: 'second', reasoning: 'high' }]
  store.settings = { defaultModel: 'a', overrides: [] }
  store.workspaces = [{ workspaceId: 'w', path: tmpdir() }]
  let selection = { provider: 'stale', model: 'stale', reasoningEffort: 'off' }
  const agent = { session: { header: { cwd: tmpdir() } }, model: { select: value => { selection = value } } }
  const admitted = []
  const controller = {
    resolveAgent: async () => ({ agent }),
    prompt: async () => { admitted.push(selection); return { accepted: true } },
    state: async () => ({ cursor: -1, queue: [] })
  }
  const runtime = createModelRuntime(store, async () => {}, controller, { list: () => [agent] })
  const tools = createSessionTools(controller, { readSession: async () => ({ events: [] }) }, 'retained', undefined, runtime)
  await tools('dsh_send', { prompt: 'test', idempotencyKey: '1' })
  assert.deepEqual(admitted[0], { provider: 'circle-a', model: 'first' })
  store.settings.defaultModel = 'b'
  await tools('dsh_send_batch', { prompts: ['test', 'again'], idempotencyKey: '2' })
  assert.deepEqual(admitted.slice(1), Array(2).fill({ provider: 'circle-b', model: 'second', reasoningEffort: 'high' }))
  store.settings.overrides = [{ workspaceId: 'w', modelId: 'a' }]
  await tools('dsh_send', { prompt: 'test', idempotencyKey: '3' })
  assert.deepEqual(admitted[3], { provider: 'circle-a', model: 'first' })
})
