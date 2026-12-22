export function taskState(events, requestId) {
  const queues = new Map()
  let status = 'not-found'
  for (const event of events) {
    if (event.type !== 'agent/inbox/spliced') continue
    const { target, start, removedCount = 0, inserted, outcome } = event.data
    if (!queues.has(target)) queues.set(target, [])
    const queue = queues.get(target)
    const incoming = inserted.map(item => item.source?.rpcId)
    const removed = queue.splice(start, removedCount, ...incoming)
    if (removed.includes(requestId)) status = outcome === 'canceled' ? 'cancelled' : 'running'
    if (incoming.includes(requestId)) status = 'queued'
  }
  return status
}

export function taskResult(events, sessionId, requestId) {
  const message = events.find(event => event.type === 'user/message' && event.data.source?.rpcId === requestId)
  if (!message) {
    const status = taskState(events, requestId)
    return { sessionId, requestId, status, completed: status === 'cancelled', messages: [] }
  }
  const start = events.findLast(event => event.type === 'turn/start' && event.seq < message.seq)
  const turnId = start?.data.turn ?? null
  const end = events.find(event => event.type === 'turn/end' && event.seq > message.seq && event.data.turn === turnId)
  const messages = events
    .filter(event => event.type === 'assistant/message' && event.seq > message.seq && event.data.turn === turnId && (!end || event.seq < end.seq))
    .map(event => ({ seq: event.seq, text: event.data.message.content.filter(block => block.type === 'text').map(block => block.text).join('') }))
    .filter(message => message.text.trim())
  return { sessionId, requestId, turnId, status: end ? end.data.reason.kind : 'running', completed: !!end, reason: end?.data.reason ?? null, messages }
}
