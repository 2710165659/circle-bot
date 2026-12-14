import { Service } from '@deepseek-ai/cordis'
import { workspaceOptions } from './workspaces.js'
import { ModelStore } from './store.js'
import { registerModelRoutes } from './routes.js'
import { createModelRuntime } from './runtime.js'

export const inject = ['llm', 'credentials', 'agents', 'webServer', 'workspaceRegistry']

export async function apply(ctx) {
  const { apply: applyPi } = await ctx.fiber.entry.parent.tree.import('@deepseek-ai/dsh-llm-pi-ai')
  const store = new ModelStore(process.env.CIRCLE_DATA_DIR, process.env.DSH_HOME)
  await store.load()
  let providers = {}
  let fingerprint
  const sync = async () => {
    store.workspaces = workspaceOptions(ctx.workspaceRegistry.list(), store.data, store.home)
    const entries = await store.refresh()
    const next = JSON.stringify(entries)
    if (next === fingerprint) return
    const profiles = {}
    for (const entry of entries) {
      const ref = `CIRCLE_MODEL_${entry.id.replace(/-/g, '_')}`
      await ctx.credentials.set(ref, entry.apiKey)
      profiles[`circle-${entry.id}`] = {
        displayName: entry.name || entry.model,
        api: ['deepseek', 'xiaomi'].includes(entry.protocol) ? 'openai-completions' : entry.protocol,
        apiKeyEnv: ref,
        baseURL: entry.baseUrl,
        streamIdleTimeoutMs: entry.timeoutSeconds * 1000,
        models: [{ id: entry.model, name: entry.name || entry.model, contextWindow: entry.maxContext, maxTokens: entry.maxTokens, input: entry.multimodal ? ['text', 'image'] : ['text'], reasoningEfforts: entry.reasoning === 'off' ? false : { off: null, low: 'low', medium: 'medium', high: 'high' } }]
      }
    }
    providers = profiles
    fingerprint = next
    ctx.emit('loader/volatile-update', [['providers']])
  }
  await sync()
  applyPi(ctx, { providers: { get: () => providers } })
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
  ctx.on('agent/request', async ({ agent }, next) => {
    const config = await next()
    const model = store.models.find(item => `circle-${item.id}` === config.provider)
    if (!model) return config
    return { ...config, maxTokens: model.maxTokens, ...(model.temperature === undefined ? {} : { temperature: model.temperature }) }
  })
  ctx.effect(() => registerModelRoutes(ctx.webServer, store, sync, () => runtime.selectAll()))
  ctx.effect(() => {
    const timer = setInterval(() => { void sync().catch(() => ctx.logger.warn('Circle 模型同步失败，请检查管理端模型配置。')) }, 3000)
    timer.unref()
    return () => clearInterval(timer)
  })
}
