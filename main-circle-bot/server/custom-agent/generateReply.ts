import { asynchronousTools } from './asynchronousTools.js'
import { addResultTime } from './toolResult.js'
import type { ConversationRun } from './ConversationRun.js'
import { runAgentLoop } from '@earendil-works/pi-agent-core'
import type { StreamFn, AgentTool } from '@earendil-works/pi-agent-core'
import { toToolDeclaration, type AssistantMessage, type Message, type Model, type SystemMessage } from '@earendil-works/pi-ai'
import { streamSimple as streamCompletions } from '@earendil-works/pi-ai/api/openai-completions'
import { streamSimple as streamResponses } from '@earendil-works/pi-ai/api/openai-responses'
import { streamSimple as streamClaude } from '@earendil-works/pi-ai/api/anthropic-messages'
import { streamSimple as streamGemini } from '@earendil-works/pi-ai/api/google-generative-ai'
import { reasoningLevels } from '../../shared/modelProfile.js'
import { aiProvider } from '../../shared/AIProviders.js'
import type { AISettings } from './AIConfig.js'
import { loadConversationImages } from './conversationImages.js'
import type { ConversationImages } from './conversationImages.js'
import type { AgentTrajectory } from './AgentTrajectory.js'
import type { ChatEntry } from './GroupAgent.js'

interface ReplyOptions {
  prompt?: string
  instructions?: string
  memory?: string
  tools?: () => Promise<AgentTool[]>
  trajectory?: AgentTrajectory
  newInputCount?: number
  run?: ConversationRun
}

function splitSystemInstructions(payload: unknown, prompts: SystemMessage[]) {
  if (!payload || typeof payload !== 'object') return
  const parts = prompts.map(({ content }) => ({ text: content }))
  if ('system' in payload && Array.isArray(payload.system)) {
    const blocks = parts.map(part => ({ type: 'text', ...part }))
    const last = { ...payload.system.at(-1), ...blocks.pop() }
    return { ...payload, system: [...payload.system.slice(0, -1), ...blocks, last] }
  }
  if ('config' in payload && payload.config && typeof payload.config === 'object') {
    return { ...payload, config: { ...payload.config, systemInstruction: { parts } } }
  }
}

export async function generateReply(settings: AISettings, history: readonly ChatEntry[], signal: AbortSignal, options: ReplyOptions = {}): Promise<string> {
  const { prompt, instructions, memory, tools, trajectory, newInputCount = history.length, run } = options
  const provider = aiProvider(settings.protocol)
  const entries = history.filter(entry => !entry.contextPrompt)
  const supportsSystemEvents = provider.api === 'openai-completions' || provider.api === 'openai-responses'
  const hasEvents = entries.some(entry => entry.role === 'system')
  const model: Model<typeof provider.api> = {
    id: settings.model, name: settings.modelName || settings.model, api: provider.api, provider: provider.provider, baseUrl: settings.baseUrl,
    reasoning: !!settings.reasoningEfforts || settings.reasoning !== 'off',
    thinkingLevelMap: settings.reasoningEfforts && Object.fromEntries(reasoningLevels.map(level => {
      const value = settings.reasoningEfforts?.[level]
      return [level, value === undefined ? null : value ?? undefined]
    })),
    input: settings.multimodal ? ['text', 'image'] : ['text'], contextWindow: settings.maxContext, maxTokens: settings.maxTokens,
    compat: supportsSystemEvents ? {
      supportsMidConvoSystemMessages: true,
      maxTokensField: provider.api === 'openai-completions' ? settings.options?.maxTokensField : undefined,
    } : undefined,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    headers: provider.id === 'xiaomi' && settings.apiKey ? { 'api-key': settings.apiKey } : undefined,
  }
  const images = settings.multimodal ? await loadConversationImages(entries, signal) : undefined
  const messages: Message[] = entries.map((entry, index) => entry.message ?? (entry.role === 'system' ? { role: 'system', content: entry.text, timestamp: entry.timestamp } : entry.role === 'user'
    ? { role: 'user', content: userContent(entry.text, images?.get(index)), timestamp: entry.timestamp }
    : {
        role: 'assistant', content: [{ type: 'text', text: entry.text }], timestamp: entry.timestamp,
        api: model.api, provider: model.provider, model: model.id, stopReason: 'stop',
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      }))
  signal.throwIfAborted()
  const available = await tools?.() ?? []
  const selectedTools = run ? asynchronousTools(available, run) : available
  const timestamp = Date.now()
  const prompts: SystemMessage[] = []
  if (prompt) prompts.push({ role: 'system', content: prompt, timestamp })
  if (instructions) prompts.push({ role: 'system', content: instructions, timestamp, toolsAdded: selectedTools.map(toToolDeclaration) })
  if (memory) prompts.push({ role: 'system', content: memory, timestamp })
  run?.prompt(prompts, messages)
  const stream: StreamFn = (selected, context, options) => {
    trajectory?.begin(selected, context, newInputCount, prompts)
    if (!supportsSystemEvents && hasEvents) {
      context = { ...context, messages: context.messages.map((message, index) => {
        if (index < prompts.length || message.role !== 'system') return message
        return { role: 'user', content: `[Internal system event]\n${message.content}`, timestamp: message.timestamp }
      }) }
    }
    if (provider.api === 'anthropic-messages') return streamClaude(selected as Model<'anthropic-messages'>, context, options)
    if (provider.api === 'google-generative-ai') return streamGemini(selected as Model<'google-generative-ai'>, context, options)
    if (provider.api === 'openai-responses') return streamResponses(selected as Model<'openai-responses'>, context, options)
    return streamCompletions(selected as Model<'openai-completions'>, context, options)
  }
  const result = await runAgentLoop([], { messages: [...prompts, ...messages], tools: selectedTools }, {
    model, apiKey: settings.apiKey || 'unused', maxTokens: settings.maxTokens, maxRetries: 0, timeoutMs: settings.timeoutSeconds * 1000,
    cacheRetention: settings.options?.cacheRetention,
    disableContinuation: true,
    finishTurn: run ? () => ({ action: 'end' }) : undefined,
    reasoning: settings.reasoning === 'off' ? undefined : settings.reasoning,
    convertToLlm: entries => entries.filter((entry): entry is Message => ['system', 'user', 'assistant', 'toolResult'].includes(entry.role)),
    onPayload: !supportsSystemEvents && instructions ? payload => splitSystemInstructions(payload, prompts) : undefined,
  }, event => {
    trajectory?.event(event)
    if (event.type !== 'message_end') return
    const message = event.message
    if (message.role === 'toolResult' && message.isError) {
      const content = message.content.map(block => block.type === 'text' ? { ...block, text: addResultTime(block.text) } : block)
      run?.append([{ ...message, content }])
    } else if (message.role === 'assistant' || message.role === 'toolResult') {
      run?.append([message])
    }
  }, signal, stream)
  const answer = result.findLast((entry): entry is AssistantMessage => entry.role === 'assistant')
  if (!answer || !['stop', 'length', ...(run && tools ? ['toolUse'] : [])].includes(answer.stopReason)) throw new Error('模型未返回可发送的文本。')
  const text = answer.content.filter(block => block.type === 'text').map(block => block.text).join('').trim()
  return text
}

function userContent(text: string, attachments?: ConversationImages) {
  if (!attachments) return text
  const description = attachments.unreadable ? `${text}\n[有图片附件下载失败或格式不受支持]` : text
  return attachments.images.length ? [{ type: 'text' as const, text: description }, ...attachments.images] : description
}
