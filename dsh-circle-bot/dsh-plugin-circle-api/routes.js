import { z } from 'zod'
import { createSchema, listSchema, taskSchema, sourceSchema } from './sessions.js'

export function registerApi(webServer, sessions, authorize, browserEntry, tokens) {
  const routes = [
    ['/circle-api/tokens', z.strictObject({ appId: sourceSchema.shape.appId, dates: z.array(z.iso.date()).length(7) }), tokens],
    ['/circle-api/sessions/interrupt', z.strictObject({ sessionId: z.string().min(1) }), args => sessions.interrupt(args)],
    ['/circle-api/browser/session', { parse: () => ({}) }, browserEntry],
    ['/circle-api/conversations/ensure', z.strictObject({ source: sourceSchema }), args => sessions.ensureWorkspace(args.source)],
    ['/circle-api/sessions/create', createSchema, args => sessions.create({ ...args, reuse: false })],
    ['/circle-api/sessions/list', listSchema, args => sessions.list(args)],
    ['/circle-api/tasks/read', taskSchema, args => sessions.task(args)],
    ['/circle-api/workspace/list', z.strictObject({ source: sourceSchema, path: z.string().optional() }), args => sessions.workspace(args)],
    ['/circle-api/workspace/write', z.strictObject({ source: sourceSchema, path: z.string().min(1), write: z.string(), encoding: z.enum(['utf8', 'base64']).optional() }), args => sessions.workspace(args)],
    ['/circle-api/workspace/read', z.strictObject({ source: sourceSchema, path: z.string().min(1) }), args => sessions.workspace({ ...args, content: true })]
  ]
  const disposers = routes.map(([path, schema, operation]) => webServer.register({ kind: 'exact', path, auth: authorize, handler: async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' })
      res.end()
      return
    }
    try {
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > (path === '/circle-api/workspace/write' ? 22 * 1024 * 1024 : 65536)) throw new Error('Request body too large.')
        chunks.push(chunk)
      }
      const args = schema.parse(JSON.parse(Buffer.concat(chunks).toString()))
      const result = await operation(args)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result))
    } catch (error) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error?.code && error.path ? 'Workspace file operation failed (' + error.code + ').' : error instanceof Error ? error.message : String(error) }))
    }
  } }))
  return () => disposers.forEach(dispose => dispose())
}
