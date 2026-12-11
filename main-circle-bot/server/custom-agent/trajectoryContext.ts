import type { TrajectoryContextEntry } from '../../shared/Trajectory.js'
import type { ConversationScope, MessageStore } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { ChatEntry } from './GroupAgent.js'

export function contextReferences(context: readonly ChatEntry[]) {
  return [...new Set(context.flatMap(({ ref }) => ref ? [ref] : []))]
}

export function trajectoryContext(_store: MessageStore, _scope: ConversationScope, context: readonly ChatEntry[]): TrajectoryContextEntry[] {
  return context.map((entry, index) => {
    const message = entry.message
    const blocks = message && Array.isArray(message.content) ? message.content : []
    const role = message?.role ?? entry.role
    const preview = blocks.map(block => block.type === 'toolCall' ? `${block.name} ${JSON.stringify(block.arguments)}` : block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : '[image]').join('\n') || entry.text || (typeof message?.content === 'string' ? message.content : '')
    return { kind: 'context', index, role, timestamp: new Date(entry.timestamp).toISOString(), preview, content: message ?? { role: entry.role, content: entry.text, timestamp: entry.timestamp } }
  })
}
