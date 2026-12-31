import { addResultTime } from './toolResult.js'
import type { ModelContextStore } from '../storage/ModelContextStore.js'
import type { ConversationRun } from './ConversationRun.js'
import { BackgroundTasks } from './BackgroundTasks.js'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { Message } from '@earendil-works/pi-ai'

export interface ChatEntry {
  role: 'user' | 'assistant' | 'system'
  text: string
  timestamp: number
  imageUrls?: string[]
  ref?: string
  message?: Message
  contextPrompt?: boolean
  modelInput?: Message
}

interface Work {
  entry?: ChatEntry
  run: (history: ChatEntry[], signal: AbortSignal, newInputCount: number, run: ConversationRun) => Promise<{ ref: string; text: string }[]>
  resolve: () => void
}
interface GroupSession {
  history: ChatEntry[]
  tasks: BackgroundTasks
  pending: Work[]
  controller: AbortController
  running: boolean
  interrupt?: () => void
}
function sessionKey(scope: ConversationScope) { return JSON.stringify([scope.appId, scope.kind, scope.target]) }

function takeBatch(pending: Work[]) {
  let size = 1
  if (pending[0].entry?.role === 'user') {
    while (pending[size]?.entry?.role === 'user') size++
  }
  return pending.splice(0, size)
}

export class GroupAgent {
  #groups = new Map<string, GroupSession>()
  error: string | null = null
  constructor(private readonly onChange: (scope: ConversationScope) => void = () => {}, private readonly contexts?: ModelContextStore) {}
  private session(scope: ConversationScope) {
    const key = sessionKey(scope)
    let session = this.#groups.get(key)
    if (!session) {
      session = { history: this.contexts?.read(scope) ?? [], tasks: new BackgroundTasks(), pending: [], controller: new AbortController(), running: false }
      this.#groups.set(key, session)
    }
    return session
  }
  private changed(scope: ConversationScope, session: GroupSession) {
    if (session.controller.signal.aborted) return
    this.contexts?.write(scope, session.history)
    this.onChange(scope)
  }
  context(scope: ConversationScope): readonly ChatEntry[] {
    return this.#groups.get(sessionKey(scope))?.history ?? this.contexts?.read(scope) ?? []
  }
  isRunning(scope: ConversationScope) { return this.#groups.get(sessionKey(scope))?.running ?? false }
  archive(scope: ConversationScope, reason: 'new' | 'compact') {
    this.contexts?.archive(scope, reason, this.context(scope))
  }
  cancel(scope: ConversationScope, clearHistory = true) {
    if (clearHistory) this.archive(scope, 'new')
    const session = this.#groups.get(sessionKey(scope))
    session?.controller.abort(new Error(clearHistory ? 'Conversation reset by /new.' : 'Conversation stopped by /stop.'))
    session?.interrupt?.()
    for (const work of session?.pending ?? []) work.resolve()
    const history = clearHistory ? [] : [...this.context(scope)]
    if (!clearHistory) {
      const completed = new Set(history.flatMap(entry => entry.message?.role === 'toolResult' ? [entry.message.toolCallId] : []))
      for (const entry of [...history]) {
        if (entry.message?.role !== 'assistant') continue
        for (const block of entry.message.content) {
          if (block.type !== 'toolCall' || completed.has(block.id)) continue
          history.push({ role: 'assistant', text: '', timestamp: Date.now(), ref: entry.ref, message: { role: 'toolResult', toolCallId: block.id, toolName: block.name, isError: true, content: [{ type: 'text', text: addResultTime('Cancelled by /stop.') }], timestamp: Date.now() } })
        }
      }
    }
    this.#groups.delete(sessionKey(scope))
    const next = this.session(scope)
    next.history = history
    this.changed(scope, next)
  }
  reset() {
    for (const session of this.#groups.values()) {
      session.controller.abort()
      session.interrupt?.()
      for (const work of session.pending) work.resolve()
    }
    this.#groups.clear()
    this.error = null
  }
  enqueue(scope: ConversationScope, entry: Omit<ChatEntry, 'role' | 'timestamp'>, run: Work['run'], role: 'user' | 'system' = 'user'): Promise<void> {
    return this.schedule(scope, run, { ...entry, role, timestamp: Date.now() })
  }
  private schedule(scope: ConversationScope, run: Work['run'], entry?: ChatEntry): Promise<void> {
    const session = this.session(scope)
    session.interrupt?.()
    return new Promise(resolve => {
      session.pending.push({ entry, run, resolve })
      void this.drain(scope, session)
    })
  }
  async command(scope: ConversationScope, action: (history: ChatEntry[], signal: AbortSignal) => Promise<ChatEntry[]>, clearsContext = false) {
    if (clearsContext) this.cancel(scope)
    const session = this.session(scope)
    return this.schedule(scope, async (_history, signal) => {
      session.history = await action([...session.history].filter(entry => entry.text || entry.message), signal)
      this.changed(scope, session)
      return []
    })
  }
  private async drain(scope: ConversationScope, session: GroupSession) {
    if (session.running) return
    session.running = true
    try {
      while (session.pending.length && !session.controller.signal.aborted) {
        const batch = takeBatch(session.pending)
        const work = batch.at(-1)!
        for (const item of batch) {
          if (item.entry) session.history.push(item.entry)
        }
        let interrupt!: () => void
        const interrupted = new Promise<void>(resolve => { interrupt = resolve })
        session.interrupt = interrupt
        if (session.pending.length) interrupt()
        let toolResults = false
        let tasks = 0
        let cleanup: (() => Promise<void>) | undefined
        const clean = () => {
          if (tasks || !cleanup) return
          const action = cleanup
          cleanup = undefined
          void action().catch(() => {})
        }
        const control: ConversationRun = {
          prompt: (prompts, inputs) => {
            if (session.controller.signal.aborted) return
            const entries = session.history.filter(entry => !entry.contextPrompt)
            for (const [index, input] of inputs.entries()) {
              if (entries[index]?.imageUrls?.length) entries[index].modelInput = input
            }
            session.history = [...prompts.map(message => ({ role: 'system' as const, text: '', timestamp: message.timestamp, message, contextPrompt: true })), ...entries]
            this.changed(scope, session)
          },
          interrupt: interrupted,
          cleanup: action => { cleanup = action; clean() },
          append: messages => {
            if (session.controller.signal.aborted) return
            for (const message of messages) {
              session.history.push({ role: message.role === 'system' ? 'system' : message.role === 'user' ? 'user' : 'assistant', text: '', timestamp: message.timestamp, ref: work.entry?.ref, message })
              if (message.role === 'toolResult') toolResults = true
            }
            this.changed(scope, session)
          },
          tasks: session.tasks,
          background: (task, toolName, callId, startedAt) => {
            const taskId = session.tasks.start(toolName, callId, startedAt)
            tasks++
            void task.then(result => {
              if (session.controller.signal.aborted) return
              const images = result.content.filter(block => block.type === 'image')
              const text = session.tasks.finish(taskId, { ...result, content: result.content.filter(block => block.type === 'text') })
              const message: Message | undefined = images.length ? {
                role: 'user', content: [{ type: 'text', text: `[Internal system event]\n${text}` }, ...images], timestamp: Date.now(),
              } : undefined
              void this.enqueue(scope, { text, message, ref: work.entry?.ref }, work.run, 'system').catch(() => {})
            }).finally(() => { tasks--; clean() })
            return taskId
          }
        }
        const { signal } = session.controller
        let abort!: () => void
        const cancelled = new Promise<never>((_, reject) => { abort = () => reject(signal.reason) })
        signal.addEventListener('abort', abort, { once: true })
        try {
          this.changed(scope, session)
          await Promise.race([work.run([...session.history], signal, work.entry ? batch.length : 0, control), cancelled])
          if (toolResults && !tasks && !session.controller.signal.aborted && !session.pending.length) session.pending.push({ run: work.run, resolve: () => {} })
        } catch (error) {
          if (!session.controller.signal.aborted) this.error = error instanceof Error ? error.message : String(error)
        } finally {
          signal.removeEventListener('abort', abort)
          session.interrupt = undefined
          clean()
          for (const item of batch) item.resolve()
        }
      }
    } finally { session.running = false }
  }
}
