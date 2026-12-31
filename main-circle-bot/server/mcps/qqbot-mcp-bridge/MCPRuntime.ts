import { callMemoryTool, memoryTools } from '../memory/tools.js'
import { addResultTime } from '../../custom-agent/toolResult.js'
import { callTaskTool, taskTools } from '../tasks/tools.js'
import { WorkspaceIntegration } from '../workspace/WorkspaceIntegration.js'
import type { BackgroundTasks } from '../../custom-agent/BackgroundTasks.js'
import { generateWorkspaceImage, imageTools } from '../image/tools.js'
import type { ReadReference } from '../image/references.js'
import type { ImageDraft } from '../../../shared/imageGeneration.js'
import { dshConnection } from '../dsh/connection.js'
import type { DshIntegration } from '../dsh/DshIntegration.js'
import { createHash } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ImageContent, TextContent } from '@earendil-works/pi-ai'
import { z } from 'zod'
import type { QQBridge } from './QQBridge.js'
import { mcpToolKey } from './MCPConfig.js'
import type { MCPEntry } from './MCPConfig.js'
import { historyImageToolName } from './tools.js'
import { callDeepSeek, deepSeekTools } from '../ds-api-mcp/tools.js'
import { prepareSearchImages, viewSearchImage } from '../ds-api-mcp/searchImages.js'
import { workspaceTools } from '../../../shared/workspaceTools.js'
import { modelTools } from './modelTools.js'

export async function connectRemote(entry: MCPEntry) {
  const client = new Client({ name: 'circle-bot', version: '1.0.0' })
  if (entry.id === 'dsh' && entry.transport === 'builtin') {
    const connection = dshConnection([])
    if (!connection) throw new Error('Missing DSH endpoint.')
    entry = { ...entry, transport: 'stream_http', url: new URL('/mcp/circle-bot', connection.base).href, headers: connection.headers }
  }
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
    if (cursor && cursors.has(cursor)) throw new Error('Invalid MCP pagination cursor.')
    if (cursor) cursors.add(cursor)
  } while (cursor)
  return tools
}

export class MCPRuntime {
  private readonly clients = new Map<string, { fingerprint: string; client: Client; server?: Server }>()
  private readonly workspace: WorkspaceIntegration
  error: string | null = null
  constructor(private readonly entries: MCPEntry[], private readonly bridge: QQBridge, private readonly allowed: (key: string) => boolean, private readonly multimodal = false, private readonly deepSeekConfig?: { baseUrl: string; apiKey: string }, private readonly dsh?: DshIntegration, private readonly imageConfig?: ImageDraft, tasks?: BackgroundTasks) {
    this.workspace = new WorkspaceIntegration({ entries }, tasks)
  }

  private imageReader(signal: AbortSignal): ReadReference {
    return source => {
      this.bridge.permission.check()
      if (typeof source === 'string') {
        if (!this.allowed(mcpToolKey('workspace', 'workspace_read_image'))) throw new Error('Workspace image access is disabled.')
        return this.workspace.readImage(this.bridge.permission.scope, source, signal)
      }
      if (!this.allowed(mcpToolKey('qq', historyImageToolName))) throw new Error('QQ image access is disabled.')
      return this.bridge.viewHistoryImage(source, signal)
    }
  }

  private localTools(id: string) {
    const { scope } = this.bridge.permission
    switch (id) {
      case 'image': {
        const settings = this.imageConfig
        if (!settings?.apiKey) throw new Error('请先配置生图服务。')
        const defaults = JSON.stringify({ model: settings.model, size: settings.size || undefined, quality: settings.quality || undefined })
        return {
          definitions: imageTools.map(tool => ({ ...tool, description: `${tool.description} Configured defaults: ${defaults}.` })),
          call: (_name: string, args: unknown, signal: AbortSignal) => generateWorkspaceImage(this.workspace, scope, settings, args, signal, this.imageReader(signal)),
        }
      }
      case 'memory': return {
        definitions: memoryTools,
        call: (name: string, args: unknown) => callMemoryTool(this.bridge.store.data, scope, name, args),
      }
      case 'tasks': return {
        definitions: taskTools,
        call: (name: string, args: unknown) => callTaskTool(this.bridge.store.data, scope, name, args),
      }
      case 'workspace': return {
        definitions: workspaceTools,
        call: (name: string, args: unknown, signal: AbortSignal) => this.workspace.call(scope, name, args, signal),
      }
      case 'qq': return {
        definitions: this.bridge.definitions(),
        call: (name: string, args: unknown, signal: AbortSignal) => this.bridge.call(name, args, signal),
      }
      default: throw new Error('Unknown built-in MCP service.')
    }
  }

  async tools(signal: AbortSignal): Promise<AgentTool[]> {
    const entries = this.entries.map(entry => ({ ...entry, catalog: entry.catalog?.map(({ name, description }) => ({ name, description })) })).filter(entry => entry.transport === 'builtin'
      ? entry.id === 'qq' || entry.id === 'deepseek' || !!entry.catalog?.some(tool => this.allowed(mcpToolKey(entry.id, tool.name)))
      : entry.enabled && (this.allowed(mcpToolKey(entry.id)) || entry.catalog?.some(tool => this.allowed(mcpToolKey(entry.id, tool.name)))))
    const tools: AgentTool[] = []
    this.error = null
    for (const entry of entries) {
      signal.throwIfAborted()
      if (entry.id === 'image' && !this.imageConfig?.apiKey) continue
      if (entry.transport === 'builtin' && entry.id === 'qq' && !this.bridge.definitions().some(tool => this.allowed(mcpToolKey(entry.id, tool.name)))) continue
      if (entry.id === 'deepseek') {
        if (!this.deepSeekConfig?.apiKey) continue
        for (const tool of deepSeekTools) {
          if (tool.name === 'deepseek_view_image' && !this.multimodal) continue
          if (entry.tools && !entry.tools.includes(tool.name)) continue
          if (!this.allowed(mcpToolKey(entry.id, tool.name))) continue
          tools.push({ name: tool.name, label: tool.name, description: tool.description, parameters: z.toJSONSchema(tool.schema), executionMode: 'sequential', execute: async (_id, args, signal) => {
            const { permission, store } = this.bridge
            permission.check()
            const callSignal = signal ? AbortSignal.any([signal, permission.signal]) : permission.signal
            callSignal.throwIfAborted()
            if (tool.name === 'deepseek_view_image') {
              const { ref, size, image } = await viewSearchImage(store, permission.scope, args, callSignal)
              permission.check()
              return { content: [{ type: 'text', text: addResultTime(JSON.stringify({ ref, size })) }, image], details: undefined }
            }
            const input = tool.name === 'deepseek_ocr' ? await this.bridge.prepareDeepSeekOcr(args as Record<string, unknown>, callSignal) : args as Record<string, unknown>
            const result = await callDeepSeek(tool.name, input, this.deepSeekConfig!, callSignal, this.imageReader(callSignal))
            permission.check()
            if (tool.name === 'deepseek_search' && (input.type === 'text_to_image' || input.type === 'image_to_image')) {
              await prepareSearchImages(store, permission.scope, result, callSignal)
              permission.check()
            }
            return { content: [{ type: 'text', text: addResultTime(JSON.stringify(result)) }], details: undefined }
          } })
        }
        continue
      }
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
          if (entry.transport === 'builtin' && entry.id !== 'dsh') {
            server = new Server({ name: entry.id, version: '1.0.0' }, { capabilities: { tools: {} } })
            const { definitions, call } = this.localTools(entry.id)
            server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions.map(tool => ({ name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema) as Tool['inputSchema'] })) }))
            server.setRequestHandler(CallToolRequestSchema, async (request, { signal: callSignal }) => {
              try {
                const { name, arguments: args } = request.params
                this.bridge.permission.check()
                if (!definitions.some(tool => tool.name === name) || !this.allowed(mcpToolKey(entry.id, name))) throw new Error('Tool disabled for this conversation.')
                if ([historyImageToolName, 'workspace_read_image'].includes(name) && !this.multimodal) throw new Error('Image input is disabled for this model.')
                const result = await call(name, args ?? {}, AbortSignal.any([signal, callSignal]))
                if ('type' in result && result.type === 'image') return { content: [result] }
                return { content: [{ type: 'text', text: JSON.stringify(result) }] }
              } catch (error) {
                return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Operation failed.' }] }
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
          if (!this.multimodal && entry.transport === 'builtin' && [historyImageToolName, 'workspace_read_image'].includes(tool.name)) continue
          if (entry.tools && !entry.tools.includes(tool.name)) continue
          if (entry.transport !== 'builtin' && !this.allowed(mcpToolKey(entry.id)) && !this.allowed(mcpToolKey(entry.id, tool.name))) continue
          if (entry.transport === 'builtin' && !this.allowed(mcpToolKey(entry.id, tool.name))) continue
          const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 8)
          const name = entry.transport === 'builtin' ? tool.name : `mcp_${hash(entry.id)}_${tool.name.replace(/[^\w-]/g, '_').slice(0, 32)}_${hash(tool.name)}`
          if (name.length > 64 || !/^[\w-]+$/.test(name)) throw new Error('Tool name exceeds protocol limits.')
          tools.push({ name, label: tool.name, description: tool.description ?? tool.name, parameters: tool.inputSchema,
            executionMode: 'sequential',
            execute: async (_id, args, callSignal) => {
              signal.throwIfAborted()
              const input = this.dsh && (entry.id === 'dsh' || entry.transport !== 'builtin') ? await this.dsh.prepare(entry, tool.name, args as Record<string, unknown>, this.bridge.permission.scope) : args as Record<string, unknown>
              const result = await client.callTool({ name: tool.name, arguments: input }, undefined, { signal: callSignal ?? signal, timeout: entry.id === 'image' ? 220_000 : 120_000 })
              signal.throwIfAborted()
              callSignal?.throwIfAborted()
              if (this.dsh && ['dsh_send', 'dsh_send_batch', 'dsh_new_session'].includes(tool.name)) {
                const text = (result.content as { type: string; text?: string }[]).find(block => block.type === 'text')?.text
                if (text) {
                  let value
                  try { value = JSON.parse(text) } catch { value = {} }
                  for (const item of result.isError ? value.accepted ?? [] : Array.isArray(value) ? value : [value]) {
                    const sessionId = item.sessionId ?? input.sessionId
                    if (sessionId && item.requestId) this.dsh.track(entry, this.bridge.permission.scope, String(sessionId), item.requestId)
                  }
                }
              }
              const content: (TextContent | ImageContent)[] = []
              for (const block of Array.isArray(result.content) ? result.content : []) {
                if (block.type === 'text') content.push({ type: 'text', text: addResultTime(block.text, tool.name) })
                if (block.type === 'image' && this.multimodal) content.push({ type: 'image', data: block.data, mimeType: block.mimeType })
              }
              if (result.isError) throw new Error(content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') || 'MCP operation failed.')
              if (!content.some(block => block.type === 'text')) content.unshift({ type: 'text', text: addResultTime('{}') })
              return { content, details: undefined }
            },
          })
        }
      } catch {
        this.error = `Could not connect to MCP service ${entry.id}.`
        signal.throwIfAborted()
        if (entry.transport === 'builtin') throw new Error(this.error)
      }
    }
    return modelTools(tools)
  }

  async close() {
    await Promise.allSettled([...this.clients.values()].map(async value => { await value.client.close(); await value.server?.close() }))
    this.clients.clear()
  }
}
