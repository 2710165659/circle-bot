import type { ScheduledMessage } from '../../../shared/conversationData.js'
import { randomUUID } from 'node:crypto'
import { beijingTime } from '../../../shared/beijingTime.js'
import type { MessageStore, ConversationScope } from './MessageStore.js'
import type { ScheduledContent } from './tools.js'

interface Job { ref: string; kind: ConversationScope['kind']; target: string; at: number; content: string }

export class ScheduledMessages {
  constructor(private readonly store: MessageStore) {
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS scheduled_messages (
        ref TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        at INTEGER NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL, detail TEXT
      );
      CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages(app_id,status,at);
    `)
  }

  create(scope: ConversationScope, input: { send_at: string; message: ScheduledContent }) {
    const at = Date.parse(input.send_at)
    if (!Number.isFinite(at) || at <= Date.now()) throw new Error('Delivery time must be in the future.')
    const ref = `s_${randomUUID()}`
    this.store.db.prepare("INSERT INTO scheduled_messages VALUES (?,?,?,?,?,?,'pending',NULL)")
      .run(ref, scope.appId, scope.kind, scope.target, at, JSON.stringify(input.message))
    return { ok: true, ref, send_at: beijingTime(at) }
  }

  records(scope: ConversationScope | { appId: string }): ScheduledMessage[] {
    const filter = 'kind' in scope ? 'AND kind=? AND target=?' : ''
    const args = 'kind' in scope ? [scope.appId, scope.kind, scope.target] : [scope.appId]
    const rows = this.store.db.prepare(`SELECT ref,kind,target,at,content,status,detail FROM scheduled_messages
      WHERE app_id=? ${filter} ORDER BY status IN ('pending','sending') DESC,
      CASE WHEN status IN ('pending','sending') THEN at ELSE -at END,ref`).all(...args) as unknown as (Job & Pick<ScheduledMessage, 'status' | 'detail'>)[]
    return rows.map(row => ({ ...row, content: JSON.parse(row.content) }))
  }

  list(scope: ConversationScope, options: { limit?: number; after?: string }) {
    const limit = options.limit ?? 20
    const key = [scope.appId, scope.kind, scope.target] as const
    const cursor = options.after ? this.store.db.prepare('SELECT at,ref FROM scheduled_messages WHERE app_id=? AND kind=? AND target=? AND ref=?').get(...key, options.after) as { at: number; ref: string } | undefined : undefined
    if (options.after && !cursor) throw new Error('Scheduled message reference does not belong to this conversation.')
    const rows = this.store.db.prepare("SELECT ref,at,content FROM scheduled_messages WHERE app_id=? AND kind=? AND target=? AND status='pending' AND (at,ref)>(?,?) ORDER BY at,ref LIMIT ?")
      .all(...key, cursor?.at ?? 0, cursor?.ref ?? '', limit + 1) as unknown as Job[]
    const tasks = rows.slice(0, limit).map(row => ({ ref: row.ref, send_at: beijingTime(row.at), message: JSON.parse(row.content) }))
    return { tasks, next: rows.length > limit ? tasks.at(-1)?.ref : undefined }
  }

  cancel(scope: ConversationScope, ref: string) {
    const result = this.store.db.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE ref=? AND app_id=? AND kind=? AND target=? AND status='pending'")
      .run(ref, scope.appId, scope.kind, scope.target)
    if (!result.changes) throw new Error('Pending delivery not found in this conversation.')
    return { ok: true }
  }

  claim(appId: string) {
    const job = this.store.db.prepare(`UPDATE scheduled_messages SET status='sending'
      WHERE ref=(SELECT ref FROM scheduled_messages WHERE app_id=? AND status='pending' AND at<=? ORDER BY at,ref LIMIT 1)
      RETURNING ref,kind,target,at,content`).get(appId, Date.now()) as unknown as Job | undefined
    if (!job) return
    const { ref, kind, target } = job
    return { ref, scope: { appId, kind, target }, at: beijingTime(job.at), content: JSON.parse(job.content) as ScheduledContent }
  }

  finish(ref: string, status: 'sent' | 'failed', detail?: string) {
    this.store.db.prepare("UPDATE scheduled_messages SET status=?,detail=? WHERE ref=? AND status='sending'").run(status, detail ?? null, ref)
  }
}
