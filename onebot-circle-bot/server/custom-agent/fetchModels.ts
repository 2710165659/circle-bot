import { aiProvider } from '../../shared/AIProviders.js'
import type { AISettings } from './AIConfig.js'

export async function fetchModels(settings: AISettings): Promise<{ id: string; name: string }[]> {
  const provider = aiProvider(settings.protocol)
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (provider.api === 'anthropic-messages') {
    headers['x-api-key'] = settings.apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else if (provider.api === 'google-generative-ai') {
    headers['x-goog-api-key'] = settings.apiKey
  } else if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`
    if (provider.id === 'xiaomi') headers['api-key'] = settings.apiKey
  }
  const base = new URL(settings.baseUrl + '/')
  if (provider.api === 'anthropic-messages' && !base.pathname.endsWith('/v1/')) base.pathname += 'v1/'
  let next: URL | undefined = new URL('models', base)
  const models = new Map<string, { id: string; name: string }>()
  const signal = AbortSignal.timeout(settings.timeoutSeconds * 1000)
  for (let page = 0; next && page < 100; page++) {
    const response = await fetch(next, { headers, signal })
    if (!response.ok) throw new Error('模型列表获取失败。')
    const result = await response.json() as Record<string, unknown>
    const entries = provider.api === 'google-generative-ai' ? result.models : result.data
    if (!Array.isArray(entries)) throw new Error('模型列表格式错误。')
    for (const entry of entries) {
      if (provider.api === 'google-generative-ai' && Array.isArray(entry.supportedGenerationMethods) && !entry.supportedGenerationMethods.includes('generateContent')) continue
      const id = provider.api === 'google-generative-ai' ? entry.name?.replace(/^models\//, '') : entry.id
      if (typeof id === 'string' && id) models.set(id, { id, name: entry.displayName || entry.display_name || id })
    }
    const cursor = provider.api === 'google-generative-ai' ? result.nextPageToken : result.has_more ? result.last_id : undefined
    next = typeof cursor === 'string' && cursor ? new URL('models', base) : undefined
    if (next) next.searchParams.set(provider.api === 'google-generative-ai' ? 'pageToken' : 'after_id', cursor as string)
  }
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id))
}
