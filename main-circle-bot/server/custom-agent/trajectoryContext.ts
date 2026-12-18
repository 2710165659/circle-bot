import { beijingTime } from '../../shared/beijingTime.js'
import type { ContextPage, ContextView, TrajectoryContextEntry } from '../../shared/Trajectory.js'
import type { ChatEntry } from './GroupAgent.js'

export function contextReferences(context: readonly ChatEntry[]) {
  return [...new Set(context.flatMap(({ ref }) => ref ? [ref] : []))]
}

export function trajectoryContext(context: readonly ChatEntry[], offset = 0): TrajectoryContextEntry[] {
  return context.map((entry, index) => {
    const message = entry.modelInput ?? entry.message
    const blocks = message && Array.isArray(message.content) ? message.content : []
    const role = message?.role ?? entry.role
    const preview = blocks.map(block => block.type === 'toolCall' ? `${block.name} ${JSON.stringify(block.arguments)}` : block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : '[image]').join('\n') || entry.text || (typeof message?.content === 'string' ? message.content : '')
    return { kind: 'context', index: offset + index, role, contextPrompt: entry.contextPrompt, timestamp: beijingTime(entry.timestamp), preview, content: message ?? { role: entry.role, content: entry.text, timestamp: entry.timestamp } }
  })
}

export function contextPage(context: readonly ChatEntry[], view: ContextView, before = context.length): ContextPage {
  const total = context.length
  const first = context.findIndex(entry => !entry.contextPrompt)
  const prompts = context.slice(0, first < 0 ? total : first)
  const toolCount = prompts.reduce((sum, entry) => sum + (entry.message?.role === 'system' ? entry.message.toolsAdded?.length ?? 0 : 0), 0)
  const contextId = JSON.stringify([first, context[first]?.timestamp, context[first]?.ref])
  const end = Math.min(total, before)
  const start = view === 'messages' ? Math.max(0, end - 20) : 0
  const items = view === 'tools' ? prompts : view === 'raw' ? context : context.slice(start, end)
  return { entries: trajectoryContext(items, start), total, toolCount, before: start || undefined, contextId }
}
