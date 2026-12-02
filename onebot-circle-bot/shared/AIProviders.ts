export const aiProviders = [
  { id: 'openai-completions', name: 'OpenAI Chat Completions', api: 'openai-completions', provider: 'openai', baseUrl: 'https://api.openai.com/v1', icon: 'openai' },
  { id: 'openai-responses', name: 'OpenAI Responses', api: 'openai-responses', provider: 'openai', baseUrl: 'https://api.openai.com/v1', icon: 'openai' },
  { id: 'deepseek', name: 'DeepSeek', api: 'openai-completions', provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', icon: 'deepseek' },
  { id: 'xiaomi', name: '小米 MiMo / GYM', api: 'openai-completions', provider: 'xiaomi', baseUrl: 'https://api.xiaomimimo.com/v1', icon: 'xiaomi' },
  { id: 'anthropic-messages', name: 'Claude', api: 'anthropic-messages', provider: 'anthropic', baseUrl: 'https://api.anthropic.com', icon: 'claude' },
  { id: 'google-generative-ai', name: 'Gemini', api: 'google-generative-ai', provider: 'google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', icon: 'gemini' },
] as const

export type AIProtocol = typeof aiProviders[number]['id']

export function aiProvider(id: string) {
  const provider = aiProviders.find(provider => provider.id === id)
  if (!provider) throw new Error('请选择有效的 API 协议。')
  return provider
}
