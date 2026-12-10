import { timingSafeEqual } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { tools } from './tools.js'

function authorized(header, token) {
  if (!token) return true
  if (typeof header !== 'string') return false
  const actual = Buffer.from(header)
  const expected = Buffer.from(`Bearer ${token}`)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function createMcpHandler(callTool, token = '') {
  const active = new Set()
  const handler = async (req, res) => {
    if (!authorized(req.headers.authorization, token)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer' })
      res.end('Unauthorized')
      return
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const server = new Server({ name: 'dsh-plugin-mcp-server', version: '1.0.0' }, { capabilities: { tools: {} } })
    active.add(server)
    let closing
    const close = () => closing ??= server.close().finally(() => active.delete(server))
    res.once('close', () => { void close().catch(() => {}) })
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      try {
        const value = await callTool(request.params.name, request.params.arguments ?? {}, extra.signal)
        return { content: [{ type: 'text', text: JSON.stringify(value) }] }
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }
      }
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch (error) {
      await close()
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'MCP request failed.' } }))
      } else if (!res.writableEnded) res.end()
    }
  }
  handler.close = () => Promise.all([...active].map(server => server.close()))
  return handler
}
