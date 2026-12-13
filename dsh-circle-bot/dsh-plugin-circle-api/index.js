import { Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { installApiAuth } from './auth.js'
import { CircleSessions } from './sessions.js'
import { registerApi } from './routes.js'

export const inject = ['webServer', 'sessionController', 'sessionQuery', 'workspaceController', 'workspaceRegistry', 'connection']
export const Config = z.object({ token: z.string().default(''), home: z.string().default('') })

export function apply(ctx, config) {
  const token = config.token || process.env.CIRCLE_DSH_API_TOKEN
  if (!token?.trim()) throw new Error('Configure CIRCLE_DSH_API_TOKEN before enabling the Circle API plugin.')
  const sessions = new CircleSessions(ctx, config.home || process.env.DSH_HOME)
  class CircleSessionService extends Service {
    constructor() { super(ctx, 'circleSessions') }
    create(args) { return sessions.create(args) }
    list(args, signal) { return sessions.list(args, signal) }
    workspace(args) { return sessions.workspace(args) }
    task(args) { return sessions.task(args) }
    assertSession(args) { return sessions.assertSession(args) }
  }
  ctx.effect(() => {
    const restoreAuth = installApiAuth(ctx.webServer.server, token)
    const disposeRoutes = registerApi(ctx.webServer, sessions, ctx.connection)
    return () => { disposeRoutes(); restoreAuth() }
  })
  ctx.plugin(CircleSessionService)
}
