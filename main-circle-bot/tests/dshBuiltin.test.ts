import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MCPConfig } from '../server/mcps/qqbot-mcp-bridge/MCPConfig.js'
import { dshConnection, dshToken } from '../server/mcps/dsh/connection.js'
import { modelTools } from '../server/mcps/qqbot-mcp-bridge/modelTools.js'

test('DSH is builtin with seven tools and no stored connection secrets', () => {
  const config = new MCPConfig()
  const settings = config.parse({ entries: config.entries })
  assert.deepEqual(settings.entries.map(entry => entry.id), ['qq', 'deepseek', 'image', 'dsh', 'workspace', 'memory', 'tasks'])
  const entry = settings.entries.find(entry => entry.id === 'dsh')!
  assert.equal(entry.transport, 'builtin')
  assert.equal(entry.catalog?.length, 7)
  assert.equal(entry.url, undefined)
  assert.equal(entry.headers, undefined)
  assert.equal(dshConnection([], entry)?.base.port, process.env.DSH_PORT ?? '47999')
  assert.equal(JSON.stringify(config.publicSettings()).includes(dshToken()), false)
})

test('主循环隐藏 DSH 注入参数，保留业务必填项和外部 MCP 的完整约束', () => {
  const parameters = {
    type: 'object', required: ['prompt', 'mode'],
    properties: { source: { type: 'object' }, prompt: { type: 'string', pattern: '.+' }, mode: { type: 'string', default: 'queue' } },
  }
  const tool = { name: 'dsh_send', label: 'dsh_send', description: 'delegate', parameters, execute: async () => ({ content: [], details: undefined }) }
  const [builtin, remote] = modelTools([tool, { ...tool, name: 'mcp_custom_dsh_send_hash' }])
  assert.deepEqual(builtin.parameters, {
    type: 'object', required: ['prompt'], properties: { prompt: { type: 'string' }, mode: { type: 'string', default: 'queue' } },
  })
  assert.deepEqual(remote.parameters, parameters)
  assert.equal(parameters.properties.prompt.pattern, '.+')
})
