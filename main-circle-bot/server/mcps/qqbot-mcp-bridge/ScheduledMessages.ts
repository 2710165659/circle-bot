import type { ScheduledMessage } from '../../../shared/conversationData.js'
import { randomUUID } from 'node:crypto'
import { beijingTime } from '../../../shared/beijingTime.js'
import type { MessageStore, ConversationScope } from './MessageStore.js'
import type { ScheduledContent } from './tools.js'

interface Job { ref: string; kind: ConversationScope['kind']; target: string; at: number; content: string }

function deliveryTime(value: string) {
  const at = Date.parse(value)
  if (!Number.isFinite(at) || at <= Date.now()) throw new Error('Delivery time must be in the future.')
  return at
}

export class ScheduledMessages {
  constructor(private readonly store: MessageStore) {
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS scheduled_messages (
        ref TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        at INTEGER NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL, detail TEXT
      );
      CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages(app_id,status,at);
    `)
    if (!store.db.prepare('PRAGMA table_info(scheduled_messages)').all().some(column => column.name === 'version')) {
      store.db.exec('ALTER TABLE scheduled_messages ADD COLUMN version INTEGER NOT NULL DEFAULT 0')
    }
  }

  create(scope: ConversationScope, input: { send_at: string; message: ScheduledContent }) {
    const at = deliveryTime(input.send_at)
    const ref = `s_${randomUUID()}`
    this.store.db.prepare("INSERT INTO scheduled_messages(ref,app_id,kind,target,at,content,status,detail) VALUES (?,?,?,?,?,?,'pending',NULL)")
      .run(ref, scope.appId, scope.kind, scope.target, at, JSON.stringify(input.message))
    return { ok: true, ref, send_at: beijingTime(at) }
  }

  update(scope: ConversationScope, input: { ref: string; send_at?: string; message?: ScheduledContent; version?: number }) {
    if (!input.send_at && !input.message) throw new Error('Provide a delivery time or message.')
    const at = input.send_at ? deliveryTime(input.send_at) : null
    const row = this.store.db.prepare(`UPDATE scheduled_messages
      SET at=COALESCE(?,at), content=COALESCE(?,content), version=version+1
      WHERE ref=? AND app_id=? AND kind=? AND target=? AND status='pending' AND version=COALESCE(?,version)
      RETURNING at`).get(at, input.message ? JSON.stringify(input.message) : null,
        input.ref, scope.appId, scope.kind, scope.target, input.version ?? null)
    if (!row) throw new Error('Pending delivery not found or changed in this conversation.')
    return { ok: true, ref: input.ref, send_at: beijingTime(Number(row.at)) }
  }

  delete(scope: ConversationScope, input: Pick<ScheduledMessage, 'ref' | 'status' | 'version'>) {
    const result = this.store.db.prepare(`DELETE FROM scheduled_messages
      WHERE ref=? AND app_id=? AND kind=? AND target=? AND status=? AND status!='sending' AND version=?`)
      .run(input.ref, scope.appId, scope.kind, scope.target, input.status, input.version)
    if (!result.changes) throw new Error('Scheduled message not found or changed in this conversation.')
    return { ok: true }
  }

  records(scope: ConversationScope | { appId: string }): ScheduledMessage[] {
    const filter = 'kind' in scope ? 'AND kind=? AND target=?' : ''
    const args = 'kind' in scope ? [scope.appId, scope.kind, scope.target] : [scope.appId]
    const rows = this.store.db.prepare(`SELECT ref,kind,target,at,content,status,detail,version FROM scheduled_messages
      WHERE app_id=? ${filter} ORDER BY status IN ('pending','sending') DESC,
      CASE WHEN status IN ('pending','sending') THEN at ELSE -at END,ref`).all(...args) as unknown as (Job & Pick<ScheduledMessage, 'status' | 'detail' | 'version'>)[]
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
