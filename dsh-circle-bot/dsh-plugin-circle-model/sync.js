const webKey = 'CIRCLE_DEEPSEEK_API_KEY'

export function createSync(ctx, store) {
  const replace = ctx.settings.replace.bind(ctx.settings)
  const set = ctx.credentials.set.bind(ctx.credentials)
  const unset = ctx.credentials.unset.bind(ctx.credentials)
  const managed = ref => ref === webKey || ref.startsWith('CIRCLE_MODEL_')
  const modelSettings = new Set(['llm-pi-ai', 'llm-deepseek', 'llm-deepseek-account'])
  function protect(service, methods, matches) {
    for (const method of methods) {
      const original = service[method]
      ctx.effect(() => {
        service[method] = function (key, ...args) {
          if (matches(key)) throw new Error('Edit managed models in Circle Bot.')
          return original.call(this, key, ...args)
        }
        return () => { service[method] = original }
      })
    }
  }
  protect(ctx.settings, ['update', 'replace', 'mutate'], ns => modelSettings.has(ns))
  protect(ctx.credentials, ['set', 'unset'], managed)

  let savedProfiles
  let running
  async function synchronize() {
    const [entries, web] = await Promise.all([store.refresh(), store.webSettings()])
    const descriptors = ctx.settings.describe()
    const current = descriptors.find(item => item.ns === 'llm-pi-ai')?.value.providers ?? {}
    const profiles = {}
    const keys = new Map()
    for (const entry of entries) {
      if (!entry.profile) continue
      const ref = entry.profile.apiKeyEnv
      if (!managed(ref) || ref === webKey) throw new Error('Invalid Circle model key reference.')
      keys.set(ref, entry.apiKey)
      profiles['circle-' + entry.id] = entry.profile
    }
    const webSettings = descriptors.find(item => item.ns === 'web-deepseek-api')?.value
    const providers = descriptors.find(item => item.ns === 'web')?.value
    const managedWeb = webSettings?.searchApiKeyEnv === webKey || webSettings?.fetchApiKeyEnv === webKey
    if (web?.apiKey) {
      const base = web.baseUrl.replace(/\/+$/, '').replace(/\/v1(?:\/tools)?$/, '') + '/v1/tools'
      const settings = { searchBaseURL: base, fetchBaseURL: base, searchApiKeyEnv: webKey, fetchApiKeyEnv: webKey }
      if (webSettings && Object.entries(settings).some(([key, value]) => webSettings[key] !== value)) {
        if (await ctx.credentials.resolve(webKey)) await unset(webKey)
        await ctx.settings.update('web-deepseek-api', settings)
      }
      keys.set(webKey, web.apiKey)
    } else if (managedWeb) {
      await replace('web-deepseek-api', {})
    }
    for (const [ref, value] of keys) {
      if ((await ctx.credentials.resolve(ref))?.value !== value) await set(ref, value)
    }
    const profileSnapshot = JSON.stringify(profiles)
    const hasManagedProviders = Object.keys(profiles).length || Object.keys(current).some(id => id.startsWith('circle-'))
    if (hasManagedProviders && savedProfiles !== profileSnapshot) {
      const others = Object.entries(current).filter(([id]) => !id.startsWith('circle-'))
      await replace('llm-pi-ai', { providers: { ...Object.fromEntries(others), ...profiles } })
    }
    if (providers && web?.apiKey) {
      const fetchProvider = web.useFetchApi ? 'deepseek-fetch-api' : 'http'
      if (providers.searchProvider !== 'deepseek-search-api' || providers.fetchProvider !== fetchProvider) {
        await ctx.settings.update('web', { searchProvider: 'deepseek-search-api', fetchProvider })
      }
    } else if (managedWeb && (providers?.searchProvider === 'deepseek-search-api' || providers?.fetchProvider === 'deepseek-fetch-api')) {
      await replace('web', { fetchProvider: 'http' })
    }
    for (const ref of [webKey, ...Object.values(current).map(profile => profile.apiKeyEnv).filter(Boolean)]) {
      if (managed(ref) && !keys.has(ref) && await ctx.credentials.resolve(ref)) await unset(ref)
    }
    savedProfiles = profileSnapshot
  }
  return () => running ??= synchronize().finally(() => { running = undefined })
}
