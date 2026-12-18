import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { installApiAuth, tokenValidator } from './auth.js'
import { createTokenActivity, tokenProjection } from './tokens.js'
import { CircleSessions } from './sessions.js'
import { registerApi } from './routes.js'

export const inject = ['webServer', 'sessionController', 'sessionQuery', 'workspaceController', 'workspaceRegistry', 'jobs', 'sessionProjections', 'sessionPersistence', 'sessions']
export const Config = z.object({ home: z.string().default('') })

export async function apply(ctx, config) {
  const projection = await ctx.sessionProjections.register(tokenProjection)
  const token = readFileSync(join(process.env.CIRCLE_DATA_DIR, 'config', 'dsh-token'), 'utf8').trim()
  const valid = tokenValidator(token)
  const authorize = ({ headers }) => valid(headers) ? 'anonymous' : 'deny'
  function browserEntry() {
    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', ctx.webServer.getOrigin() + '/', entries)
    const entry = entries.find(item => item.open)
    if (!entry) throw new Error('DSH Web entry unavailable.')
    return { url: entry.url }
  }
  const sessions = new CircleSessions(ctx, config.home || process.env.DSH_HOME)
  const tokens = createTokenActivity(ctx, sessions.home, projection)
  class CircleSessionService extends Service {
    constructor() { super(ctx, 'circleSessions') }
    authorize(request) { return authorize(request) }
    ensureWorkspace(source) { return sessions.ensureWorkspace(source) }
    create(args) { return sessions.create(args) }
    list(args, signal) { return sessions.list(args, signal) }
    workspace(args) { return sessions.workspace(args) }
    task(args) { return sessions.task(args) }
    interrupt(args, signal) { return sessions.interrupt(args, signal) }
    assertSession(args) { return sessions.assertSession(args) }
  }
  ctx.effect(() => {
    const restoreAuth = installApiAuth(ctx.webServer.server, token)
    const disposeRoutes = registerApi(ctx.webServer, sessions, authorize, browserEntry, tokens)
    return () => { disposeRoutes(); restoreAuth() }
  })
  ctx.plugin(CircleSessionService)
}
