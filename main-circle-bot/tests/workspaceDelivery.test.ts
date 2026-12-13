import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QQBridge } from '../server/mcps/qqbot-mcp-bridge/QQBridge.js'
import { ConversationPermission } from '../server/mcps/qqbot-mcp-bridge/ConversationPermission.js'
import type { QQApi } from '../server/qqbot-sdk/QQApi.js'
import type { MessageStore } from '../server/mcps/qqbot-mcp-bridge/MessageStore.js'
import type { WorkspaceIntegration } from '../server/mcps/workspace/WorkspaceIntegration.js'

test('QQ sends a workspace text attachment as file bytes with its original filename', async () => {
  const calls: { path: string; body: any }[] = []
  const api = { request: async (path: string, body: unknown) => {
    calls.push({ path, body })
    return path.endsWith('/files') ? { file_info: 'uploaded' } : { id: 'sent', timestamp: new Date().toISOString() }
  } } as unknown as QQApi
  const scope = { appId: 'app', kind: 'private' as const, target: 'user' }
  const signal = new AbortController().signal
  const permission = new ConversationPermission(scope, api, 'message', 'ref', 'user', signal, () => true)
  const store = { nextSequence: () => 1, save: () => ({ ref: 'sent-ref' }) } as unknown as MessageStore
  const data = Buffer.from('workspace content').toString('base64')
  const workspace = { resolveFile: async (source: unknown, path: string) => {
    assert.deepEqual(source, scope)
    assert.equal(path, 'dsh_workspace_test.md')
    return `data:application/octet-stream;name=dsh_workspace_test.md;base64,${data}`
  } } as unknown as WorkspaceIntegration
  const bridge = new QQBridge(permission, store, { id: 'bot', name: 'Bot' }, () => {}, undefined, false, workspace)
  await bridge.call('qq_send_file', { source: 'dsh_workspace_test.md' }, signal)
  assert.equal(calls[0].body.file_data, data)
  assert.equal(calls[0].body.file_name, 'dsh_workspace_test.md')
  assert.equal(calls[1].body.media.file_info, 'uploaded')
})
