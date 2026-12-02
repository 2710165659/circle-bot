import { createHash } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import { z } from 'zod'
import type { QQBridge } from './QQBridge.js'
import { mcpToolKey } from './MCPConfig.js'
import type { MCPEntry } from './MCPConfig.js'

export async function connectRemote(entry: MCPEntry) {
  const client = new Client({ name: 'circle-bot', version: '1.0.0' })
  const requestInit = { headers: entry.headers }
  const url = new URL(entry.url!)
  const transport = entry.transport === 'sse'
    ? new SSEClientTransport(url, { requestInit, eventSourceInit: { fetch: (input, init) => {
      const headers = new Headers(entry.headers)
      new Headers(init?.headers).forEach((value, name) => headers.set(name, value))
      return fetch(input, { ...init, headers })
    } } })
    : new StreamableHTTPClientTransport(url, { requestInit })
  try { await client.connect(transport, { timeout: 15_000 }); return client }
  catch (error) { await client.close().catch(() => {}); throw error }
}

export async function listTools(client: Client) {
  const tools: Tool[] = []
  const cursors = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await client.listTools({ cursor }, { timeout: 15_000 })
    tools.push(...page.tools)
    cursor = page.nextCursor
    if (cursor && cursors.has(cursor)) throw new Error('MCP 分页异常。')
    if (cursor) cursors.add(cursor)
  } while (cursor)
  return tools
}

export class MCPRuntime {
  private readonly clients = new Map<string, { fingerprint: string; client: Client; server?: Server }>()
  error: string | null = null
  constructor(private readonly entries: MCPEntry[], private readonly bridge: QQBridge, private readonly allowed: (key: string) => boolean) {}

  async tools(signal: AbortSignal): Promise<AgentTool[]> {
    const entries = structuredClone(this.entries).filter(entry => entry.enabled && (entry.transport === 'builtin' || this.allowed(mcpToolKey(entry.id))))
    const tools: AgentTool[] = []
    this.error = null
    for (const entry of entries) {
      signal.throwIfAborted()
      if (entry.transport === 'builtin' && !this.bridge.definitions().some(tool => this.allowed(mcpToolKey(entry.id, tool.name)))) continue
      const fingerprint = JSON.stringify([entry.transport, entry.url, entry.headers])
      let connected = this.clients.get(entry.id)
      if (connected && connected.fingerprint !== fingerprint) {
        await connected.client.close().catch(() => {})
        await connected.server?.close().catch(() => {})
        this.clients.delete(entry.id)
        connected = undefined
      }
      try {
        if (!connected) {
          let server: Server | undefined
          let client: Client
          if (entry.transport === 'builtin') {
            server = new Server({ name: 'qq', version: '1.0.0' }, { capabilities: { tools: {} } })
            const definitions = this.bridge.definitions()
            server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions.map(tool => ({ name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema) as Tool['inputSchema'] })) }))
            server.setRequestHandler(CallToolRequestSchema, async request => {
              try {
                const result = await this.bridge.call(request.params.name, request.params.arguments ?? {})
                return { content: [{ type: 'text', text: JSON.stringify(result) }] }
              } catch (error) {
                return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : '操作失败。' }] }
              }
            })
            const [local, remote] = InMemoryTransport.createLinkedPair()
            await server.connect(remote)
            client = new Client({ name: 'agent', version: '1.0.0' })
            await client.connect(local)
          } else client = await connectRemote(entry)
          connected = { fingerprint, client, server }
          this.clients.set(entry.id, connected)
        }
        const client = connected.client
        for (const tool of await listTools(client)) {
          if (entry.tools && !entry.tools.includes(tool.name)) continue
          if (entry.transport === 'builtin' && !this.allowed(mcpToolKey(entry.id, tool.name))) continue
          const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 8)
          const name = entry.transport === 'builtin' ? tool.name : `mcp_${hash(entry.id)}_${tool.name.replace(/[^\w-]/g, '_').slice(0, 32)}_${hash(tool.name)}`
          if (name.length > 64 || !/^[\w-]+$/.test(name)) throw new Error('工具名称超出模型协议限制。')
          tools.push({ name, label: tool.name, description: tool.description ?? tool.name, parameters: tool.inputSchema,
            executionMode: 'sequential',
            execute: async (_id, args, callSignal) => {
              signal.throwIfAborted()
              const result = await client.callTool({ name: tool.name, arguments: args as Record<string, unknown> }, undefined, { signal: callSignal ?? signal, timeout: 120_000 })
              const content = Array.isArray(result.content) ? result.content.filter(block => block.type === 'text').map(block => ({ type: 'text' as const, text: String(block.text) })) : []
              if (result.isError) throw new Error(content.map(block => block.text).join('\n') || 'MCP 操作失败。')
              return { content, details: undefined }
            },
          })
        }
      } catch {
        this.error = `MCP ${entry.name} 连接失败。`
        signal.throwIfAborted()
        if (entry.transport === 'builtin') throw new Error(this.error)
      }
    }
    return tools
  }

  async close() {
    await Promise.allSettled([...this.clients.values()].map(async value => { await value.client.close(); await value.server?.close() }))
    this.clients.clear()
  }
}
