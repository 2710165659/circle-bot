import { createSync } from './sync.js'
import { Service } from '@deepseek-ai/cordis'
import { workspaceOptions } from './workspaces.js'
import { ModelStore } from './store.js'
import { registerModelRoutes } from './routes.js'
import { createModelRuntime } from './runtime.js'

export const inject = ['llm', 'settings', 'credentials', 'agents', 'webServer', 'workspaceRegistry']

export async function apply(ctx) {
  const store = new ModelStore(process.env.CIRCLE_DATA_DIR, process.env.DSH_HOME)
  await store.load()
  const synchronize = createSync(ctx, store)
  const sync = async () => {
    store.workspaces = workspaceOptions(ctx.workspaceRegistry.list(), store.data, store.home)
    await synchronize()
  }
  class CircleDefaultModel extends Service {
    constructor() { super(ctx, 'agentDefaultModel') }
    currentSelection() { return store.selection() }
    async saveSelection() { throw new Error('请在 Circle 模型设置中配置默认模型。') }
  }
  ctx.plugin(CircleDefaultModel)
  const runtime = createModelRuntime(store, sync, undefined, ctx.agents)
  ctx.inject(['sessionController'], child => {
    const admission = createModelRuntime(store, sync, child.sessionController, child.agents)
    class CircleModelService extends Service {
      constructor() { super(child, 'circleModels') }
      prepare(sessionId) { return admission.prepare(sessionId) }
    }
    child.plugin(CircleModelService)
  })
  const select = runtime.select
  ctx.on('agent/created', async ({ agent }) => { await sync(); select(agent) })
  ctx.on('agent/status', ({ agent, status }) => { if (status === 'running') select(agent) })
  ctx.effect(() => registerModelRoutes(ctx.webServer, store, sync, () => runtime.selectAll()))
  ctx.effect(() => {
    const timer = setInterval(() => { void sync().catch(() => ctx.logger.warn('Circle 模型同步失败，请检查管理端模型配置。')) }, 3000)
    timer.unref()
    return () => clearInterval(timer)
  })
}
