import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { connectRemote, listTools, MCPRuntime } from '../server/mcps/qqbot-mcp-bridge/MCPRuntime.js'
import { dshConnection } from '../server/mcps/dsh/connection.js'

test('DSH is builtin with seven tools and no stored connection secrets', () => {
  const config = new MCPConfig()
  const settings = config.parse({ entries: config.entries })
  assert.deepEqual(settings.entries.map(entry => entry.id), ['qq', 'deepseek', 'image', 'dsh', 'workspace', 'memory', 'tasks'])
  const entry = settings.entries.find(entry => entry.id === 'dsh')!
  assert.equal(entry.transport, 'builtin')
  assert.equal(entry.catalog?.length, 7)
  assert.equal(entry.url, undefined)
  assert.equal(entry.headers, undefined)
  assert.equal(dshConnection([], entry)?.base.port, process.env.DSH_PORT)
  assert.equal(JSON.stringify(config.publicSettings()).includes(process.env.CIRCLE_DSH_API_TOKEN!), false)
})
