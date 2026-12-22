import { joinAssistantStreamText } from '@deepseek-ai/dsh-llm/assistant-stream'

export function currentTurn(events) {
  const start = events.findLast(event => event.type === 'turn/start')
  if (!start) return null
  const ended = events.some(event => event.type === 'turn/end' && event.data?.turn === start.data?.turn && event.seq > start.seq)
  if (ended) return null
  const step = events.findLast(event => event.type === 'step/start' && event.data?.turn === start.data?.turn)
  return { turn: start.data?.turn ?? null, step: step?.data?.step ?? null }
}

export function lastTurn(events) {
  const event = [...events].reverse().find(item => item.type === 'turn/end')
  if (!event) return null
  const reason = event.data?.reason
  const failure = reason?.error ?? reason?.failure
  return {
    reason: reason?.kind ?? reason ?? 'unknown',
    ...(failure ? { failure } : {})
  }
}

function messageRole(event) {
  if (event.type === 'user/message') return 'user'
  if (event.type === 'assistant/message') return 'assistant'
  if (event.type === 'tool/call' || event.type === 'tool/result') return 'tool'
  return undefined
}

function blockText(block, includeToolCalls) {
  if (!block || typeof block !== 'object') return ''
  if (block.type === 'text') return typeof block.text === 'string' ? block.text : ''
  if (block.type === 'tool-call' && includeToolCalls) return JSON.stringify({ id: block.id, name: block.name, arguments: block.arguments })
  if (block.type === 'image') return '[image]'
  if (block.type === 'file') return `[file:${block.attachment?.name ?? 'file'}]`
  return ''
}

function eventText(event, includeToolCalls) {
  if (event.type === 'tool/call') return JSON.stringify({ name: event.data?.name, arguments: event.data?.arguments })
  const message = event.type === 'user/message' ? event.data : event.data?.message
  if (!message) return JSON.stringify(event.data ?? null)
  if (Array.isArray(message.content)) return message.content.map(block => blockText(block, includeToolCalls)).filter(Boolean).join('\n')
  if (typeof message.text === 'string') return message.text
  return JSON.stringify(message)
}

function truncateText(text, maxChars) {
  if (text.length <= maxChars) return { text, truncated: false }
  return { text: text.slice(0, maxChars), truncated: true }
}

function toolSummary(events, turn) {
  const calls = new Map()
  for (const { type, data } of events) {
    if (data?.turn !== turn) continue
    if (type === 'tool/call') calls.set(data.callId, { name: data.name, status: 'running' })
    if (type === 'tool/result') {
      const call = calls.get(data.message.toolCallId)
      if (call) call.status = data.message.isError ? 'failed' : 'completed'
    }
  }
  const tools = [...calls.values()]
  return {
    total: tools.length,
    running: tools.filter(tool => tool.status === 'running').length,
    failed: tools.filter(tool => tool.status === 'failed').length,
    recent: tools.slice(-5)
  }
}

export function liveProgress(events, args, attempt) {
  const current = currentTurn(events)
  if (!current) return
  const progress = { ...current }
  if (args.role !== 'user') progress.tools = toolSummary(events, current.turn)
  if (attempt && attempt.turn === current.turn && attempt.step === current.step) {
    const text = joinAssistantStreamText(attempt.stream)
    if (text.trim()) progress.partial = truncateText(text, args.maxCharsPerMessage)
  }
  return progress
}

export function historyPage(events, args) {
  const messages = []
  let nextSeq = args.sinceSeq
  let truncated = false
  let characters = 0
  let hasMore = false
  for (const event of events) {
    if (event.seq <= args.sinceSeq) continue
    const role = messageRole(event)
    const selected = role && (args.role === 'all' || role === args.role) && (args.includeToolCalls || role !== 'tool')
    if (selected) {
      const text = eventText(event, args.includeToolCalls)
      if (text.trim()) {
        const limited = truncateText(text, args.maxCharsPerMessage)
        if (messages.length >= 100 || characters + limited.text.length > 200000) {
          hasMore = true
          break
        }
        truncated ||= limited.truncated
        characters += limited.text.length
        messages.push({ seq: event.seq, role, type: event.type, text: limited.text, time: event.time })
      }
    }
    nextSeq = event.seq
  }
  return { messages, nextSeq, hasMore, truncated }
}
