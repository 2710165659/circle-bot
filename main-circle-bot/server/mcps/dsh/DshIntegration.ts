import type { TokenDay } from '../../../shared/ManagementStatus.js'
import { dshConnection } from './connection.js'
import type { DatabaseSync } from 'node:sqlite'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'
import type { MCPConfig, MCPEntry } from '../qqbot-mcp-bridge/MCPConfig.js'

export interface DshWorkspace { workspaceId: string; path: string }
interface PendingTask { id: number; scope: string; endpoint: string; session_id: string; request_id: string; result: string | null }
export interface DshCompletion { sessionId: string; requestId: string; status: string; completed?: boolean; messages?: { seq: number; text: string }[]; reason?: unknown }

export class DshIntegration {
  private readonly creating = new Map<string, Promise<DshWorkspace>>()
  private readonly controller = new AbortController()
  private timer?: ReturnType<typeof setInterval>
  private polling = false
  private lastTask = 0
  private deliver?: (scope: ConversationScope, result: DshCompletion) => Promise<void>

  constructor(private readonly db: DatabaseSync, private readonly config: MCPConfig) {
    db.exec(`CREATE TABLE IF NOT EXISTS dsh_tasks (
      id INTEGER PRIMARY KEY, scope TEXT NOT NULL, endpoint TEXT NOT NULL,
      session_id TEXT NOT NULL, request_id TEXT NOT NULL, result TEXT,
      delivered INTEGER NOT NULL DEFAULT 0, error TEXT,
      UNIQUE(endpoint,session_id,request_id)
    )`)
  }

  private connection(entry?: MCPEntry) {
    return dshConnection(this.config.entries, entry)
  }

  private async request<T>(path: string, body: unknown, entry?: MCPEntry): Promise<T> {
    const connection = this.connection(entry)
    if (!connection) throw new Error('Missing DSH endpoint.')
    const response = await fetch(new URL(path, connection.base), {
      method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(30000)]),
    })
    const result = await response.json() as T & { error?: string }
    if (!response.ok) throw new Error(`DSH API ${response.status}: ${result.error ?? response.statusText}`)
    return result
  }

  async tokens(appId: string, dates: string[]) {
    const days = await this.request<TokenDay[]>('/circle-api/tokens', { appId, dates })
    if (!Array.isArray(days) || days.length !== dates.length || days.some((day, index) => day.date !== dates[index] ||
      ![day.input, day.output, day.cacheRead, day.cacheWrite, day.total, day.requests].every(value => Number.isSafeInteger(value) && value >= 0))) {
      throw new Error('Invalid DSH token statistics.')
    }
    return days
  }

  ensure(scope: ConversationScope, entry?: MCPEntry) {
    if (!this.connection(entry)) return Promise.resolve(undefined)
    const key = JSON.stringify([scope, this.connection(entry)!.base.origin])
    let pending = this.creating.get(key)
    if (!pending) {
      pending = this.request<DshWorkspace>('/circle-api/conversations/ensure', { source: scope }, entry)
      this.creating.set(key, pending)
      void pending.finally(() => this.creating.delete(key)).catch(() => {})
    }
    return pending
  }

  async prepare(entry: MCPEntry, name: string, input: Record<string, unknown>, scope: ConversationScope) {
    if (entry.id !== 'dsh' && !entry.catalog?.some(tool => tool.name === 'dsh_send') && !entry.url?.includes('/mcp/circle-bot')) return input
    if (name === 'dsh_new_session') return { ...input, source: scope }
    if (name === 'dsh_list_sessions') {
      const session = await this.ensure(scope, entry)
      if (!session) throw new Error('Unable to create the conversation DSH workspace.')
      return { ...input, source: scope, workspaceId: session.workspaceId }
    }
    if (['dsh_send', 'dsh_status', 'dsh_history', 'dsh_interrupt', 'dsh_send_batch'].includes(name)) return { ...input, source: scope }
    return input
  }

  track(entry: MCPEntry, scope: ConversationScope, sessionId: string, requestId: string) {
    const endpoint = this.connection(entry)!.base.origin
    this.db.prepare('INSERT OR IGNORE INTO dsh_tasks(scope,endpoint,session_id,request_id) VALUES(?,?,?,?)')
      .run(JSON.stringify(scope), endpoint, sessionId, requestId)
  }

  async cancel(scope: ConversationScope) {
    const tasks = this.db.prepare('SELECT * FROM dsh_tasks WHERE scope=? AND delivered=0').all(JSON.stringify(scope)) as unknown as PendingTask[]
    this.db.prepare('UPDATE dsh_tasks SET delivered=1 WHERE scope=? AND delivered=0').run(JSON.stringify(scope))
    const sessions = new Set<string>()
    for (const task of tasks) {
      const key = JSON.stringify([task.endpoint, task.session_id])
      if (sessions.has(key)) continue
      sessions.add(key)
      const entry = this.config.entries.find(item => item.id === 'dsh' ? this.connection(item)?.base.origin === task.endpoint : item.url && new URL(item.url).origin === task.endpoint)
      if (!entry && this.connection()?.base.origin !== task.endpoint) throw new Error('The DSH task endpoint is no longer configured.')
      await this.request('/circle-api/sessions/interrupt', { sessionId: task.session_id }, entry)
    }
  }

  start(deliver: (scope: ConversationScope, result: DshCompletion) => Promise<void>) {
    this.deliver = deliver
    this.timer = setInterval(() => { void this.poll() }, 2000)
    this.timer.unref()
    void this.poll()
  }

  async poll() {
    if (this.polling || this.controller.signal.aborted || !this.deliver) return
    this.polling = true
    try {
      const tasks = this.db.prepare('SELECT * FROM dsh_tasks WHERE delivered=0 ORDER BY CASE WHEN id>? THEN 0 ELSE 1 END,id LIMIT 20').all(this.lastTask) as unknown as PendingTask[]
      for (const task of tasks) {
        if (this.controller.signal.aborted) break
        this.lastTask = task.id
        try {
          const entry = this.config.entries.find(item => item.id === 'dsh' ? this.connection(item)?.base.origin === task.endpoint : item.url && new URL(item.url).origin === task.endpoint)
          if (!entry && this.connection()?.base.origin !== task.endpoint) throw new Error('The DSH task endpoint is no longer configured.')
          const result = task.result ? JSON.parse(task.result) as DshCompletion : await this.request<DshCompletion>('/circle-api/tasks/read', { sessionId: task.session_id, requestId: task.request_id }, entry)
          if (!result.completed) continue
          this.db.prepare('UPDATE dsh_tasks SET result=?,error=NULL WHERE id=?').run(JSON.stringify(result), task.id)
          if ((this.db.prepare('SELECT delivered FROM dsh_tasks WHERE id=?').get(task.id) as { delivered: number }).delivered) continue
          await this.deliver(JSON.parse(task.scope) as ConversationScope, result)
          this.db.prepare('UPDATE dsh_tasks SET delivered=1,error=NULL WHERE id=?').run(task.id)
        } catch (error) {
          this.db.prepare('UPDATE dsh_tasks SET error=? WHERE id=?').run(error instanceof Error ? error.message : String(error), task.id)
        }
      }
    } finally { this.polling = false }
  }

  stop() { if (this.timer) clearInterval(this.timer); this.controller.abort() }
}
