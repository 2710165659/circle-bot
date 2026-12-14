import { resolve } from 'node:path'
import { FileSystemSkillProvider } from '@deepseek-ai/dsh-skill-filesystem'

export const inject = ['skills', 'webServer', 'workspaceRegistry']

export function workspaceSkills(ctx, control) {
  const providers = new Map()
  const name = 'circle-workspace'
  function provider(cwd) {
    const root = resolve(cwd, 'skills')
    if (!providers.has(root)) {
      providers.set(root, new FileSystemSkillProvider(ctx, control, {
        providerName: name, includeDefaultRoots: false, customSkillDirs: [root],
      }))
    }
    return providers.get(root)
  }
  return {
    name,
    async list(options) {
      if (!options.cwd || options.host) return []
      const result = await provider(options.cwd).list(options)
      const items = Array.isArray(result) ? result : result.candidates
      const candidates = items.map(item => ({ ...item, rank: 50 }))
      return Array.isArray(result) ? candidates : { ...result, candidates }
    },
    get(candidate, options) {
      return provider(options.cwd).get(candidate, options)
    },
  }
}

export function apply(ctx) {
  let refresh
  ctx.skills.registerProvider(control => {
    refresh = control.invalidate
    return workspaceSkills(ctx, control)
  })
  ctx.on('agent/created', () => refresh())
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/circle-skills/catalog',
    async handler(req, res) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      try {
        const id = new URL(req.url, 'http://localhost').searchParams.get('workspace')
        const workspace = id && ctx.workspaceRegistry.get(id)
        if (id && !workspace) throw new Error('工作区不存在。')
        refresh()
        const catalog = await ctx.skills.list({ cwd: workspace?.path })
        const skills = catalog.map(({ name, description, provider, source }) => ({
          name, description,
          workspace: provider === 'circle-workspace' || source === 'project-dsh' || source === 'project-agents',
        }))
        skills.sort((a, b) => Number(b.workspace) - Number(a.workspace) || a.name.localeCompare(b.name))
        const workspaces = ctx.workspaceRegistry.list().map(({ id, title, path }) => ({ id, name: title || path }))
        res.end(JSON.stringify({ skills, workspaces }))
      } catch (error) {
        res.writeHead(400)
        res.end(JSON.stringify({ error: error.message }))
      }
    },
  }))
}
