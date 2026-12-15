import { PROTECTED_PLUGINS } from '@deepseek-ai/dsh-official-bundles'
import { workspaceRemarks } from './workspaces.js'

const circlePlugins = [
  '@local/dsh-plugin-circle-api',
  '@local/dsh-plugin-mcp-server',
  '@local/dsh-plugin-circle-web',
  '@local/dsh-plugin-circle-model',
  '@local/dsh-plugin-circle-skills',
]

export function apply(ctx) {
  ctx.inject(['webServer', 'workspaceRegistry'], child => {
    child.effect(() => child.webServer.register({
      kind: 'exact', path: '/circle-web/workspace-remarks',
      handler(req, res) {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        try {
          const remarks = workspaceRemarks(child.workspaceRegistry.list(), process.env.CIRCLE_DATA_DIR, process.env.DSH_HOME)
          res.end(JSON.stringify(remarks))
        } catch {
          res.writeHead(503)
          res.end('{}')
        }
      },
    }))
  })
  ctx.effect(() => {
    const added = circlePlugins.filter(name => !PROTECTED_PLUGINS.has(name))
    for (const name of added) PROTECTED_PLUGINS.add(name)
    return () => {
      for (const name of added) PROTECTED_PLUGINS.delete(name)
    }
  })
}
