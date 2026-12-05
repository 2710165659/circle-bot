import type { TrajectoryContextEntry } from '../../shared/Trajectory.js'
import type { ConversationScope, MessageStore } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { ChatEntry } from './GroupAgent.js'

export function contextReferences(context: readonly ChatEntry[]) {
  return context.flatMap(({ ref }) => ref ? [ref] : [])
}

export function trajectoryContext(store: MessageStore, scope: ConversationScope, context: readonly ChatEntry[]): TrajectoryContextEntry[] {
  const refs = contextReferences(context)
  const messages = store.historyByRefs(scope, refs)
  const events = store.trajectory.summaries([...messages.keys()])
  return context.flatMap<TrajectoryContextEntry>(({ ref, text, timestamp }) => {
    if (!ref) return [{ kind: 'summary', text, timestamp: new Date(timestamp).toISOString() }]
    const message = messages.get(ref)
    return message ? [{ kind: 'message', message, events: events.get(ref) ?? [] }] : []
  })
}
