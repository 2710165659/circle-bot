import { runAgentLoop } from '@earendil-works/pi-agent-core'
import type { StreamFn, AgentTool } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, Message, Model } from '@earendil-works/pi-ai'
import { streamSimple as streamCompletions } from '@earendil-works/pi-ai/api/openai-completions'
import { streamSimple as streamResponses } from '@earendil-works/pi-ai/api/openai-responses'
import { streamSimple as streamClaude } from '@earendil-works/pi-ai/api/anthropic-messages'
import { streamSimple as streamGemini } from '@earendil-works/pi-ai/api/google-generative-ai'
import { aiProvider } from '../../shared/AIProviders.js'
import type { AISettings } from './AIConfig.js'
import { loadConversationImages } from './conversationImages.js'
import type { ConversationImages } from './conversationImages.js'
import type { AgentTrajectory } from './AgentTrajectory.js'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'

export interface ChatEntry {
  role: 'user' | 'assistant'
  text: string
  timestamp: number
  imageUrls?: string[]
  ref?: string
}

export async function generateReply(settings: AISettings, history: readonly ChatEntry[], signal: AbortSignal, tools?: () => Promise<AgentTool[]>, prompt = '', trajectory?: AgentTrajectory, newInputCount = history.length): Promise<string> {
  const provider = aiProvider(settings.protocol)
  const model: Model<typeof provider.api> = {
    id: settings.model, name: settings.model, api: provider.api, provider: provider.provider, baseUrl: settings.baseUrl,
    reasoning: settings.reasoning !== 'off', input: settings.multimodal ? ['text', 'image'] : ['text'], contextWindow: settings.maxContext, maxTokens: settings.maxTokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    headers: provider.id === 'xiaomi' && settings.apiKey ? { 'api-key': settings.apiKey } : undefined,
  }
  const images = settings.multimodal ? await loadConversationImages(history, signal) : undefined
  const messages: Message[] = history.map((entry, index) => entry.role === 'user'
    ? { role: 'user', content: userContent(entry.text, images?.get(index)), timestamp: entry.timestamp }
    : {
        role: 'assistant', content: [{ type: 'text', text: entry.text }], timestamp: entry.timestamp,
        api: model.api, provider: model.provider, model: model.id, stopReason: 'stop',
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      })
  const stream: StreamFn = (selected, context, options) => {
    trajectory?.begin(selected, context, newInputCount)
    if (provider.api === 'anthropic-messages') return streamClaude(selected as Model<'anthropic-messages'>, context, options)
    if (provider.api === 'google-generative-ai') return streamGemini(selected as Model<'google-generative-ai'>, context, options)
    if (provider.api === 'openai-responses') return streamResponses(selected as Model<'openai-responses'>, context, options)
    return streamCompletions(selected as Model<'openai-completions'>, context, options)
  }
  const result = await runAgentLoop([], { messages }, {
    model, apiKey: settings.apiKey || 'unused', maxTokens: settings.maxTokens, maxRetries: 0, timeoutMs: settings.timeoutSeconds * 1000,
    temperature: settings.temperature,
    disableContinuation: true,
    reasoning: settings.reasoning === 'off' ? undefined : settings.reasoning,
    onPayload: payload => {
      const body = payload as Record<string, unknown>
      const customTarget = provider.api === 'google-generative-ai' ? body.config as Record<string, unknown> : body
      Object.assign(customTarget, settings.parameters)
      if (settings.topP !== undefined) {
        if (provider.api === 'google-generative-ai') {
          customTarget.topP = settings.topP
        } else body.top_p = settings.topP
      }
      return body
    },
    convertToLlm: entries => entries.filter((entry): entry is Message => ['system', 'user', 'assistant', 'toolResult'].includes(entry.role)),
    prepareRequest: tools || prompt ? async ({ context }) => {
      const selected = await tools?.() ?? []
      return { context: { tools: selected, messages: [
        { role: 'system' as const, content: prompt, timestamp: Date.now(), toolsAdded: selected.map(({ name, description, parameters }) => ({ name, description, parameters })) },
        ...context.messages.filter(entry => entry.role !== 'system'),
      ] } }
    } : undefined,
  }, event => trajectory?.event(event), signal, stream)
  const answer = result.findLast((entry): entry is AssistantMessage => entry.role === 'assistant')
  if (!answer || !['stop', 'length'].includes(answer.stopReason) || answer.content.some(block => block.type === 'toolCall')) throw new Error('模型未返回可发送的文本。')
  const text = answer.content.filter(block => block.type === 'text').map(block => block.text).join('').trim()
  return text
}

function userContent(text: string, attachments?: ConversationImages) {
  if (!attachments) return text
  const description = attachments.unreadable ? `${text}\n[有图片附件下载失败或格式不受支持]` : text
  return attachments.images.length ? [{ type: 'text' as const, text: description }, ...attachments.images] : description
}

interface PendingMessage {
  entry: ChatEntry
  run: (history: ChatEntry[], signal: AbortSignal, newInputCount: number) => Promise<{ ref: string; text: string }[]>
}

interface PendingCommand {
  command: (history: ChatEntry[], signal: AbortSignal) => Promise<ChatEntry[]>
  clearsContext?: boolean
}

interface GroupSession {
  history: ChatEntry[]
  pending: (PendingMessage | PendingCommand)[]
  running?: Promise<void>
  pendingResets: number
}

function sessionKey({ appId, kind, target }: ConversationScope) {
  return JSON.stringify([appId, kind, target])
}

export class GroupAgent {
  #groups = new Map<string, GroupSession>()
  #controller = new AbortController()
  error: string | null = null

  constructor(private readonly onChange: (scope: ConversationScope) => void = () => {}) {}

  restore(scope: ConversationScope, history: readonly ChatEntry[]) {
    const key = sessionKey(scope)
    if (!this.#groups.has(key)) {
      this.#groups.set(key, { history: [...history], pending: [], pendingResets: 0 })
      this.onChange(scope)
    }
  }

  reset(clearHistory = true) {
    this.#controller.abort()
    this.#controller = new AbortController()
    if (clearHistory) this.#groups.clear()
    this.error = null
  }

  context(scope: ConversationScope): readonly ChatEntry[] {
    const session = this.#groups.get(sessionKey(scope))
    return session && session.pendingResets === 0 ? session.history : []
  }

  enqueue(scope: ConversationScope, entry: Omit<ChatEntry, 'role' | 'timestamp'>, run: PendingMessage['run']): Promise<void> {
    const pending = this.schedule(sessionKey(scope), { entry: { ...entry, role: 'user', timestamp: Date.now() }, run })
    this.onChange(scope)
    return pending
  }

  command(scope: ConversationScope, command: PendingCommand['command'], clearsContext = false): Promise<void> {
    const group = sessionKey(scope)
    let session = this.#groups.get(group)
    if (!session) {
      session = { history: [], pending: [], pendingResets: 0 }
      this.#groups.set(group, session)
    }
    if (clearsContext) {
      session.pendingResets++
      session.history = []
    }
    const pending = this.schedule(group, { command, clearsContext })
    this.onChange(scope)
    return pending
  }

  private schedule(group: string, work: PendingMessage | PendingCommand) {
    let session = this.#groups.get(group)
    if (!session) {
      session = { history: [], pending: [], pendingResets: 0 }
      this.#groups.set(group, session)
    }
    session.pending.push(work)
    session.running ??= this.drain(session, this.#controller.signal)
    return session.running
  }

  private async drain(session: GroupSession, signal: AbortSignal) {
    await Promise.resolve()
    try {
      while (!signal.aborted && session.pending.length) {
        try {
          this.error = null
          const first = session.pending[0]
          if ('command' in first) {
            session.pending.shift()
            try {
              const updated = await first.command([...session.history], signal)
              if (!signal.aborted) session.history = updated
            } finally {
              if (first.clearsContext) {
                session.pendingResets = Math.max(0, session.pendingResets - 1)
                if (!signal.aborted) session.history = []
              }
              this.onChangeFromSession(session)
            }
            continue
          }
          const commandIndex = session.pending.findIndex(work => 'command' in work)
          const batch = session.pending.splice(0, commandIndex < 0 ? session.pending.length : commandIndex) as PendingMessage[]
          session.history.push(...batch.map(({ entry }) => entry))
          this.onChangeFromSession(session)
          const sent = await batch.at(-1)!.run([...session.history], signal, batch.length)
          if (signal.aborted) return
          session.history.push(...sent.filter(({ text }) => !!text).map(message => ({ ...message, role: 'assistant' as const, timestamp: Date.now() })))
          this.onChangeFromSession(session)
        } catch (error) {
          if (!signal.aborted) this.error = error instanceof Error ? error.message : 'AI 回复失败。'
        }
      }
    } finally {
      session.running = undefined
    }
  }

  private onChangeFromSession(session: GroupSession) {
    for (const [key, current] of this.#groups) {
      if (current !== session) continue
      const [appId, kind, target] = JSON.parse(key) as [string, ConversationScope['kind'], string]
      this.onChange({ appId, kind, target })
      return
    }
  }
}
