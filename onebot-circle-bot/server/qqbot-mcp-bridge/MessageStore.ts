import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { LiveMessage } from '../../shared/LiveMessage.js'
import { historyMessage, messageReferences, quoteReference } from '../storage/historyMessage.js'

export interface ConversationScope {
  appId: string
  kind: 'group' | 'private'
  target: string
}

export interface StoredMessage extends LiveMessage {
  ref: string
  direction: 'received' | 'sent'
  raw: Record<string, unknown>
  recalled: boolean
}

export interface HistoryQuery {
  query?: string
  start?: string
  end?: string
  direction?: 'received' | 'sent'
  limit?: number
  before?: string
  attachments?: boolean
}

export class MessageStore {
  readonly db: DatabaseSync

  constructor(directory = resolve(process.env.CIRCLE_DATA_DIR ?? './data', 'db')) {
    mkdirSync(directory, { recursive: true })
    this.db = new DatabaseSync(resolve(directory, 'messages.sqlite'))
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS messages (
        row_id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, app_id TEXT NOT NULL,
        kind TEXT NOT NULL, target TEXT NOT NULL, platform_id TEXT NOT NULL,
        sender TEXT NOT NULL, nickname TEXT NOT NULL, avatar TEXT, text TEXT NOT NULL,
        timestamp TEXT NOT NULL, time_ms INTEGER NOT NULL, images TEXT NOT NULL,
        direction TEXT NOT NULL, raw TEXT NOT NULL, recalled INTEGER NOT NULL DEFAULT 0,
        UNIQUE(app_id,kind,target,platform_id)
      );
      CREATE INDEX IF NOT EXISTS messages_scope ON messages(app_id,kind,target,row_id);
      CREATE INDEX IF NOT EXISTS messages_time ON messages(app_id,kind,target,time_ms);
      CREATE TABLE IF NOT EXISTS handles (
        ref TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        category TEXT NOT NULL, value TEXT NOT NULL,
        UNIQUE(app_id,kind,target,category,value)
      );
      CREATE TABLE IF NOT EXISTS reply_sequences (
        app_id TEXT NOT NULL, message_id TEXT NOT NULL, sequence INTEGER NOT NULL,
        PRIMARY KEY(app_id,message_id)
      );
    `)
  }

  save(scope: ConversationScope, message: LiveMessage, direction: StoredMessage['direction'], raw: object): { ref: string; inserted: boolean } {
    const ref = `m_${randomUUID()}`
    const timestamp = Number.isFinite(Date.parse(message.timestamp)) ? message.timestamp : new Date().toISOString()
    const result = this.db.prepare(`INSERT OR IGNORE INTO messages
      (ref,app_id,kind,target,platform_id,sender,nickname,avatar,text,timestamp,time_ms,images,direction,raw)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      ref, scope.appId, scope.kind, scope.target, message.id, message.sender, message.nickname,
      message.avatar ?? null, message.text, timestamp, Date.parse(timestamp), JSON.stringify(message.images), direction, JSON.stringify(raw),
    )
    if (!result.changes && direction === 'sent') {
      this.db.prepare(`UPDATE messages SET text=?,raw=?,images=? WHERE app_id=? AND kind=? AND target=? AND platform_id=? AND direction='sent'`)
        .run(message.text, JSON.stringify(raw), JSON.stringify(message.images), scope.appId, scope.kind, scope.target, message.id)
    }
    const saved = this.db.prepare('SELECT ref FROM messages WHERE app_id=? AND kind=? AND target=? AND platform_id=?')
      .get(scope.appId, scope.kind, scope.target, message.id) as { ref: string }
    return { ref: saved.ref, inserted: Number(result.changes) > 0 }
  }

  recent(appId: string, kind: 'group' | 'private'): LiveMessage[] {
    const rows = this.db.prepare('SELECT * FROM messages WHERE app_id=? AND kind=? ORDER BY row_id DESC LIMIT 100').all(appId, kind)
    return rows.reverse().map(row => {
      const { ref, direction, raw, recalled, ...message } = this.decode(row)
      return message
    })
  }

  hasAvatar(appId: string, url: string) {
    return !!this.db.prepare('SELECT 1 FROM messages WHERE app_id=? AND avatar=? LIMIT 1').get(appId, url)
  }

  history(scope: ConversationScope, before?: string) {
    const args: (string | number)[] = [scope.appId, scope.kind, scope.target]
    const earlier = before ? 'AND row_id < COALESCE((SELECT row_id FROM messages WHERE app_id=? AND kind=? AND target=? AND platform_id=?), 0)' : ''
    const rows = this.db.prepare(`SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? ${earlier} ORDER BY row_id DESC LIMIT 101`)
      .all(...args, ...(before ? [...args, before] : [])).map(row => this.decode(row))
    const page = rows.slice(0, 100)
    const references = new Map<string, StoredMessage>()
    for (const message of page) for (const ref of messageReferences(message)) references.set(ref, message)
    const unresolved = new Set(page.map(quoteReference).filter((ref): ref is string => !!ref && !references.has(ref)))
    if (unresolved.size) {
      const query = this.db.prepare(`SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? AND (
        platform_id=? OR json_extract(raw,'$.ext_info.ref_idx')=? OR EXISTS (
          SELECT 1 FROM json_each(raw,'$.message_scene.ext') AS ext
          WHERE (ext.type='text' AND ext.value=?) OR (ext.type='object' AND json_extract(ext.value,'$.msg_idx')=?)
        )) ORDER BY row_id DESC LIMIT 1`)
      for (const ref of unresolved) {
        const row = query.get(...args, ref, ref, `msg_idx=${ref}`, ref)
        if (row) references.set(ref, this.decode(row))
      }
    }
    const names = new Map<string, string | undefined>()
    const nameOf = (id: string) => {
      if (!names.has(id)) {
        const row = this.db.prepare(`SELECT nickname FROM messages WHERE app_id=? AND kind=? AND target=? AND nickname NOT IN ('', '未提供昵称')
          AND (sender=? OR json_extract(raw,'$.author.id')=?) ORDER BY row_id DESC LIMIT 1`).get(...args, id, id)
        names.set(id, row?.nickname as string | undefined)
      }
      return names.get(id)
    }
    return { messages: page.reverse().map(item => historyMessage(item, references, nameOf)), before: rows.length > 100 ? page[0].id : undefined }
  }

  find(scope: ConversationScope, ref: string): StoredMessage {
    const row = this.db.prepare('SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? AND ref=?').get(scope.appId, scope.kind, scope.target, ref)
    if (!row) throw new Error('消息引用不存在或不属于当前会话。')
    return this.decode(row)
  }

  query(scope: ConversationScope, query: HistoryQuery) {
    const where = ['app_id=?', 'kind=?', 'target=?']
    const values: (string | number)[] = [scope.appId, scope.kind, scope.target]
    if (query.query) { where.push("text LIKE ? ESCAPE '\\'"); values.push(`%${query.query.replace(/[\\%_]/g, '\\$&')}%`) }
    if (query.direction) { where.push('direction=?'); values.push(query.direction) }
    for (const [bound, operator] of [[query.start, '>='], [query.end, '<=']] as const) {
      if (!bound) continue
      const time = Date.parse(bound)
      if (!Number.isFinite(time)) throw new Error('时间格式无效。')
      where.push(`time_ms ${operator} ?`)
      values.push(time)
    }
    if (query.attachments !== undefined) {
      where.push(query.attachments ? "(images!='[]' OR json_array_length(raw,'$.attachments')>0)" : "images='[]' AND COALESCE(json_array_length(raw,'$.attachments'),0)=0")
    }
    if (query.before) {
      this.find(scope, query.before)
      const row = this.db.prepare('SELECT row_id FROM messages WHERE ref=?').get(query.before) as { row_id: number }
      where.push('row_id<?')
      values.push(row.row_id)
    }
    const limit = Math.max(1, Math.min(100, query.limit ?? 20))
    const rows = this.db.prepare(`SELECT * FROM messages WHERE ${where.join(' AND ')} ORDER BY row_id DESC LIMIT ?`).all(...values, limit + 1)
    const hasMore = rows.length > limit
    const selected = rows.slice(0, limit).map(row => this.decode(row))
    const items = selected.reverse().map(message => ({
      ref: message.ref, time: message.timestamp, name: message.nickname, direction: message.direction,
      text: message.text.slice(0, 2000), recalled: message.recalled || undefined,
      files: (Array.isArray(message.raw.attachments) ? message.raw.attachments : []).map((file: { filename?: string; content_type?: string; url?: string }) => ({ name: file.filename, type: file.content_type, url: file.url })),
    }))
    return { messages: items, next: hasMore ? selected[0]?.ref : undefined }
  }

  markRecalled(scope: ConversationScope, ref: string) {
    this.find(scope, ref)
    this.db.prepare('UPDATE messages SET recalled=1 WHERE ref=?').run(ref)
  }

  handle(scope: ConversationScope, category: string, value: unknown): string {
    const serialized = JSON.stringify(value)
    const existing = this.db.prepare('SELECT ref FROM handles WHERE app_id=? AND kind=? AND target=? AND category=? AND value=?')
      .get(scope.appId, scope.kind, scope.target, category, serialized) as { ref: string } | undefined
    if (existing) return existing.ref
    const ref = `r_${randomUUID()}`
    this.db.prepare('INSERT INTO handles VALUES (?,?,?,?,?,?)').run(ref, scope.appId, scope.kind, scope.target, category, serialized)
    return ref
  }

  resolve<T>(scope: ConversationScope, category: string, ref: string): T {
    const row = this.db.prepare('SELECT value FROM handles WHERE app_id=? AND kind=? AND target=? AND category=? AND ref=?')
      .get(scope.appId, scope.kind, scope.target, category, ref) as { value: string } | undefined
    if (!row) throw new Error('引用不存在或不属于当前会话。')
    return JSON.parse(row.value) as T
  }

  updateHandle(scope: ConversationScope, category: string, ref: string, value: unknown) {
    this.resolve(scope, category, ref)
    this.db.prepare('UPDATE handles SET value=? WHERE ref=?').run(JSON.stringify(value), ref)
  }

  nextSequence(appId: string, messageId: string): number {
    const row = this.db.prepare(`INSERT INTO reply_sequences VALUES (?,?,1)
      ON CONFLICT(app_id,message_id) DO UPDATE SET sequence=sequence+1 RETURNING sequence`).get(appId, messageId) as { sequence: number }
    return row.sequence
  }

  close() { this.db.close() }

  private decode(row: Record<string, unknown>): StoredMessage {
    return {
      ref: String(row.ref), id: String(row.platform_id), conversation: String(row.target), sender: String(row.sender),
      nickname: String(row.nickname), avatar: row.avatar ? String(row.avatar) : undefined,
      text: String(row.text), timestamp: String(row.timestamp), images: JSON.parse(String(row.images)),
      direction: row.direction as StoredMessage['direction'], raw: JSON.parse(String(row.raw)), recalled: !!row.recalled,
    }
  }
}
