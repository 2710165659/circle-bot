import z from '@deepseek-ai/schemastery'
import { createSessionTools } from './session.js'
import { createMcpHandler } from './http.js'

export const inject = ['sessionController', 'sessionQuery', 'webServer', 'circleSessions', 'circleModels']

export const Config = z.object({
  sessionId: z.string().default(''),
  path: z.string().default('/mcp/circle-bot'),
  token: z.string().default('')
})

export function apply(ctx, config = {}) {
  const path = config.path ?? '/mcp/circle-bot'
  if (!path.startsWith('/') || path.startsWith('//') || /[?#\s]/.test(path)) throw new Error('MCP path must be an absolute URL pathname.')
  const callTool = createSessionTools(ctx.sessionController, ctx.sessionQuery, config.sessionId ?? '', ctx.circleSessions, ctx.circleModels)
  const handler = createMcpHandler(callTool, config.token ?? '')
  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({ kind: 'exact', path, auth: request => ctx.circleSessions.authorize(request), handler })
    return async () => {
      disposeRoute()
      await handler.close()
    }
  })
}
