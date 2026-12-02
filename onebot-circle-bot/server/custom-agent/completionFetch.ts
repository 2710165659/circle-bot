import type { AISettings } from './AIConfig.js'

interface CompletionMessage {
  role: string
  content?: string | { type: string; text?: string }[] | null
  tool_calls?: Record<string, unknown>[]
  reasoning_content?: string
  refusal?: string
}

export function completionFetch(mode: AISettings['completionMode'], request: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    if (!mode || mode === 'stream') return request(input, init)
    if (typeof init?.body !== 'string') throw new Error('无法读取模型请求。')
    const body = JSON.parse(init.body)
    const { stream_options, ...parameters } = body
    const response = await request(input, { ...init, body: JSON.stringify({ ...parameters, stream: false }) })
    if (!response.ok) return response
    const result = await response.json() as {
      id: string; created: number; model: string; usage?: object
      choices: { index: number; message: CompletionMessage; finish_reason: string }[]
    }
    if (!Array.isArray(result.choices) || !result.choices.length) throw new Error('模型接口未返回完整响应。')
    const previous = (body.messages as CompletionMessage[]).filter(message => message.role === 'assistant').map(message => {
      if (typeof message.content === 'string') return message.content
      return Array.isArray(message.content) ? message.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('') : ''
    }).join('')
    const choices = result.choices.map(choice => {
      const message = choice.message
      if (!message || (message.content != null && typeof message.content !== 'string')) throw new Error('模型接口返回的正文格式无效。')
      const content = typeof message.content === 'string' ? message.content : undefined
      const text = mode === 'replay' && previous && content?.startsWith(previous) ? content.slice(previous.length) : content
      return { index: choice.index, finish_reason: null, delta: {
        role: 'assistant', content: text, refusal: message.refusal, reasoning_content: message.reasoning_content,
        tool_calls: message.tool_calls?.map((tool, index) => ({ ...tool, index })),
      } }
    })
    const common = { id: result.id, object: 'chat.completion.chunk', created: result.created, model: result.model }
    const chunks = [
      { ...common, choices },
      { ...common, choices: result.choices.map(choice => ({ index: choice.index, delta: {}, finish_reason: choice.finish_reason })), usage: result.usage },
    ]
    const headers = new Headers(response.headers)
    headers.set('content-type', 'text/event-stream')
    headers.delete('content-length')
    headers.delete('content-encoding')
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: response.status, headers })
  }
}
