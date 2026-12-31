import { ConversationData } from '../../storage/ConversationData.js'
import { beijingTime } from '../../../shared/beijingTime.js'
import { dataDirectory } from '../../config/paths.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { HistoryMessage, LiveMessage } from '../../../shared/LiveMessage.js'
import { historyMessage, messageAttachments, messageReferences, modelGroupMentions, modelMentionText, modelQuote, quotePreview, quoteReference } from '../../storage/historyMessage.js'
import { TrajectoryStore } from '../../storage/TrajectoryStore.js'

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
  after?: number
  contextOnly?: boolean
  excludeRef?: string
  attachments?: boolean
}

export class MessageStore {
  readonly data: ConversationData
  readonly db: DatabaseSync
  readonly trajectory: TrajectoryStore

  constructor(directory = resolve(dataDirectory, 'db')) {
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
      CREATE INDEX IF NOT EXISTS messages_activity ON messages(app_id,time_ms);
      CREATE TABLE IF NOT EXISTS handles (
        ref TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        category TEXT NOT NULL, value TEXT NOT NULL,
        UNIQUE(app_id,kind,target,category,value)
      );
      CREATE INDEX IF NOT EXISTS handles_expiry ON handles(category,json_extract(value,'$.expiresAt'));
      CREATE TABLE IF NOT EXISTS reply_sequences (
        app_id TEXT NOT NULL, message_id TEXT NOT NULL, sequence INTEGER NOT NULL,
        PRIMARY KEY(app_id,message_id)
      );
      CREATE TABLE IF NOT EXISTS context_resets (
        app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, row_id INTEGER NOT NULL,
        PRIMARY KEY(app_id,kind,target)
      );
      CREATE TABLE IF NOT EXISTS context_excluded_messages (ref TEXT PRIMARY KEY);
    `)
    this.initializeSearch()
    this.data = new ConversationData(this.db)
    this.trajectory = new TrajectoryStore(this.db)
  }

  private initializeSearch() {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='messages_fts'").get()) {
        this.db.exec(`
          CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='messages', content_rowid='row_id', tokenize='trigram');
          CREATE TRIGGER messages_fts_insert AFTER INSERT ON messages BEGIN
            INSERT INTO messages_fts(rowid,text) VALUES(new.row_id,new.text);
          END;
          CREATE TRIGGER messages_fts_delete AFTER DELETE ON messages BEGIN
            INSERT INTO messages_fts(messages_fts,rowid,text) VALUES('delete',old.row_id,old.text);
          END;
          CREATE TRIGGER messages_fts_update AFTER UPDATE OF text ON messages WHEN old.text<>new.text BEGIN
            INSERT INTO messages_fts(messages_fts,rowid,text) VALUES('delete',old.row_id,old.text);
            INSERT INTO messages_fts(rowid,text) VALUES(new.row_id,new.text);
          END;
          INSERT INTO messages_fts(messages_fts) VALUES('rebuild');
        `)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  save(scope: ConversationScope, message: LiveMessage, direction: StoredMessage['direction'], raw: object) {
    const ref = `m_${randomUUID()}`
    const parsed = Date.parse(message.timestamp)
    const timestamp = Number.isFinite(parsed) ? parsed : Date.now()
    const result = this.db.prepare(`INSERT OR IGNORE INTO messages
      (ref,app_id,kind,target,platform_id,sender,nickname,avatar,text,timestamp,time_ms,images,direction,raw)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      ref, scope.appId, scope.kind, scope.target, message.id, message.sender, message.nickname,
      message.avatar ?? null, message.text, beijingTime(timestamp), timestamp, JSON.stringify(message.images), direction, JSON.stringify(raw),
    )
    if (!result.changes && direction === 'sent') {
      this.db.prepare(`UPDATE messages SET text=?,raw=?,images=? WHERE app_id=? AND kind=? AND target=? AND platform_id=? AND direction='sent'`)
        .run(message.text, JSON.stringify(raw), JSON.stringify(message.images), scope.appId, scope.kind, scope.target, message.id)
    }
    const saved = this.db.prepare('SELECT ref,time_ms FROM messages WHERE app_id=? AND kind=? AND target=? AND platform_id=?')
      .get(scope.appId, scope.kind, scope.target, message.id) as { ref: string; time_ms: number }
    return { ref: saved.ref, inserted: Number(result.changes) > 0, timestamp: beijingTime(saved.time_ms) }
  }

  recent(appId: string, kind: 'group' | 'private'): LiveMessage[] {
    const rows = this.db.prepare('SELECT * FROM messages WHERE app_id=? AND kind=? ORDER BY row_id DESC LIMIT 100').all(appId, kind)
    return rows.reverse().map(row => {
      const { ref, direction, raw, recalled, ...message } = this.decode(row)
      return message
    })
  }

  scopes(appId: string): ConversationScope[] {
    return this.db.prepare('SELECT DISTINCT app_id, kind, target FROM messages WHERE app_id=?').all(appId).map(row => ({ appId: String(row.app_id), kind: String(row.kind) as ConversationScope['kind'], target: String(row.target) }))
  }

  resetContext(scope: ConversationScope, commandRef: string) {
    const command = this.db.prepare('SELECT row_id FROM messages WHERE ref=? AND app_id=? AND kind=? AND target=?').get(commandRef, scope.appId, scope.kind, scope.target) as { row_id: number } | undefined
    if (!command) throw new Error('Command message not found.')
    this.db.prepare(`INSERT INTO context_resets (app_id,kind,target,row_id) VALUES (?,?,?,?)
      ON CONFLICT(app_id,kind,target) DO UPDATE SET row_id=excluded.row_id`).run(scope.appId, scope.kind, scope.target, command.row_id)
    this.excludeFromContext(commandRef)
  }

  contextReset(scope: ConversationScope, botId?: string) {
    const saved = this.db.prepare('SELECT row_id FROM context_resets WHERE app_id=? AND kind=? AND target=?').get(scope.appId, scope.kind, scope.target) as { row_id: number } | undefined
    const latest = this.db.prepare(`SELECT m.row_id,m.ref FROM messages m WHERE m.app_id=? AND m.kind=? AND m.target=? AND m.direction='received' AND trim(m.text)='/new' AND m.row_id>?
      AND EXISTS (SELECT 1 FROM messages sent WHERE sent.app_id=m.app_id AND sent.kind=m.kind AND sent.target=m.target AND sent.direction='sent'
        AND sent.text='已开启新对话。' AND json_extract(sent.raw,'$.msg_id')=m.platform_id AND sent.row_id>m.row_id)
      ORDER BY m.row_id DESC LIMIT 1`).get(scope.appId, scope.kind, scope.target, saved?.row_id ?? 0) as { row_id: number; ref: string } | undefined
    if (!latest) return saved?.row_id
    this.resetContext(scope, latest.ref)
    return latest.row_id
  }

  excludeFromContext(ref: string) {
    this.db.prepare('INSERT OR IGNORE INTO context_excluded_messages (ref) VALUES (?)').run(ref)
  }

  hasAvatar(appId: string, url: string) {
    return !!this.db.prepare('SELECT 1 FROM messages WHERE app_id=? AND avatar=? LIMIT 1').get(appId, url)
  }

  groupAttachment(scope: ConversationScope, url: string) {
    if (scope.kind !== 'group') return
    const urls = [url]
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'https:') { parsed.protocol = 'http:'; urls.push(parsed.href) }
      else if (parsed.protocol === 'http:') { parsed.protocol = 'https:'; urls.push(parsed.href) }
    } catch {}
    return this.db.prepare(`SELECT json_extract(a.value,'$.filename') AS filename, json_extract(a.value,'$.content_type') AS content_type
      FROM messages m, json_each(m.raw,'$.attachments') a
      WHERE m.app_id=? AND m.kind='group' AND m.target=?
        AND json_extract(a.value,'$.url') IN (SELECT value FROM json_each(?)) LIMIT 1`).get(scope.appId, scope.target, JSON.stringify(urls)) as { filename?: string; content_type?: string } | undefined
  }

  history(scope: ConversationScope, before?: string) {
    const args: (string | number)[] = [scope.appId, scope.kind, scope.target]
    const earlier = before ? 'AND row_id < COALESCE((SELECT row_id FROM messages WHERE app_id=? AND kind=? AND target=? AND platform_id=?), 0)' : ''
    const rows = this.db.prepare(`SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? ${earlier} ORDER BY row_id DESC LIMIT 101`)
      .all(...args, ...(before ? [...args, before] : [])).map(row => this.decode(row))
    const page = rows.slice(0, 100)
    const beforeId = rows.length > 100 ? page.at(-1)?.id : undefined
    return { messages: [...this.historyMessages(scope, page).values()].reverse(), before: beforeId }
  }

  historyByRefs(scope: ConversationScope, refs: string[]) {
    if (!refs.length) return new Map<string, HistoryMessage>()
    const rows = this.db.prepare(`SELECT * FROM messages WHERE app_id=? AND kind=? AND target=?
      AND ref IN (SELECT value FROM json_each(?)) ORDER BY row_id DESC`).all(scope.appId, scope.kind, scope.target, JSON.stringify(refs))
    return this.historyMessages(scope, rows.map(row => this.decode(row)))
  }

  private historyMessages(scope: ConversationScope, page: StoredMessage[]) {
    const args = [scope.appId, scope.kind, scope.target]
    const references = this.references(scope, page)
    const names = new Map<string, string | undefined>()
    const nameOf = (id: string) => {
      if (!names.has(id)) {
        const row = this.db.prepare(`SELECT nickname FROM messages WHERE app_id=? AND kind=? AND target=? AND nickname NOT IN ('', '未提供昵称')
          AND (sender=? OR json_extract(raw,'$.author.id')=?) ORDER BY row_id DESC LIMIT 1`).get(...args, id, id)
        names.set(id, row?.nickname as string | undefined)
      }
      return names.get(id)
    }
    return new Map(page.map(item => [item.ref, historyMessage(item, references, nameOf)]))
  }

  find(scope: ConversationScope, ref: string): StoredMessage {
    const row = this.db.prepare('SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? AND ref=?').get(scope.appId, scope.kind, scope.target, ref)
    if (!row) throw new Error('Message reference not found in this conversation.')
    return this.decode(row)
  }

  quote(scope: ConversationScope, message: StoredMessage) {
    const reference = quoteReference(message)
    if (!reference) return
    const quoted = this.references(scope, [message]).get(reference)
    return { ...quotePreview(message, reference, quoted), direction: quoted?.direction }
  }

  modelQuote(scope: ConversationScope, message: StoredMessage, botId?: string) {
    const reference = quoteReference(message)
    if (reference) return modelQuote(message, reference, this.references(scope, [message]).get(reference), botId)
  }

  private references(scope: ConversationScope, messages: StoredMessage[]) {
    const references = new Map<string, StoredMessage>()
    for (const message of messages) for (const ref of messageReferences(message)) {
      if (!references.has(ref)) references.set(ref, message)
    }
    const unresolved = new Set(messages.map(quoteReference).filter((ref): ref is string => !!ref && !references.has(ref)))
    if (!unresolved.size) return references
    const query = this.db.prepare(`SELECT * FROM messages WHERE app_id=? AND kind=? AND target=? AND (
      platform_id=? OR json_extract(raw,'$.ext_info.ref_idx')=? OR EXISTS (
        SELECT 1 FROM json_each(raw,'$.message_scene.ext') AS ext
        WHERE CASE ext.type WHEN 'text' THEN ext.value=? WHEN 'object' THEN json_extract(ext.value,'$.msg_idx')=? ELSE 0 END
      )) ORDER BY row_id DESC LIMIT 1`)
    for (const ref of unresolved) {
      const row = query.get(scope.appId, scope.kind, scope.target, ref, ref, `msg_idx=${ref}`, ref)
      if (row) references.set(ref, this.decode(row))
    }
    return references
  }

  query(scope: ConversationScope, query: HistoryQuery, botId?: string) {
    const where = ['app_id=?', 'kind=?', 'target=?']
    const values: (string | number)[] = [scope.appId, scope.kind, scope.target]
    const keyword = query.query
    const indexed = keyword && !keyword.includes('\0') && [...keyword].length >= 3
    const rowId = indexed ? 'messages_fts.rowid' : 'row_id'
    if (indexed) {
      where.push('messages_fts MATCH ?')
      values.push('"' + keyword.replaceAll('"', '""') + '"')
    }
    if (keyword) {
      where.push("messages.text LIKE ? ESCAPE '\\'")
      values.push(`%${keyword.replace(/[\\%_]/g, '\\$&')}%`)
    }
    if (query.direction) { where.push('direction=?'); values.push(query.direction) }
    for (const [bound, operator] of [[query.start, '>='], [query.end, '<=']] as const) {
      if (!bound) continue
      const time = Date.parse(bound)
      if (!Number.isFinite(time)) throw new Error('Invalid time.')
      where.push(`time_ms ${operator} ?`)
      values.push(time)
    }
    if (query.attachments !== undefined) {
      where.push(query.attachments ? "(images!='[]' OR json_array_length(raw,'$.attachments')>0)" : "images='[]' AND COALESCE(json_array_length(raw,'$.attachments'),0)=0")
    }
    if (query.before) {
      this.find(scope, query.before)
      const row = this.db.prepare('SELECT row_id FROM messages WHERE ref=?').get(query.before) as { row_id: number }
      where.push(`${rowId}<?`)
      values.push(row.row_id)
    }
    if (query.after !== undefined) {
      where.push(`${rowId}>?`)
      values.push(query.after)
    }
    if (query.contextOnly) {
      where.push('ref NOT IN (SELECT ref FROM context_excluded_messages)')
      where.push("NOT (direction='sent' AND messages.text='已开启新对话。')")
    }
    if (query.excludeRef) { where.push('ref!=?'); values.push(query.excludeRef) }
    const limit = Math.max(1, Math.min(100, query.limit ?? 20))
    const source = indexed ? 'messages_fts CROSS JOIN messages ON messages.row_id=messages_fts.rowid' : 'messages'
    const rows = this.db.prepare(`SELECT messages.* FROM ${source} WHERE ${where.join(' AND ')} ORDER BY ${rowId} DESC LIMIT ?`).all(...values, limit + 1)
    const hasMore = rows.length > limit
    const selected = rows.slice(0, limit).map(row => this.decode(row))
    const references = this.references(scope, selected)
    const items = selected.reverse().map(message => {
      const reference = quoteReference(message)
      return {
        ref: message.ref, time: message.timestamp, name: message.nickname === '未提供昵称' ? 'Unknown' : message.nickname, direction: message.direction,
        member_openid: scope.kind === 'group' && message.direction === 'received' ? message.sender : undefined,
        text: modelMentionText(message.text, message, botId).slice(0, 2000), recalled: message.recalled || undefined,
        mentions: scope.kind === 'group' ? modelGroupMentions(message, botId) : undefined,
        files: messageAttachments(message, 'Attachment').map(({ name, type, url, image }) => ({ name, type, url, image })),
        quote: reference && !message.recalled ? modelQuote(message, reference, references.get(reference), botId) : undefined,
      }
    })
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
    if (!row) throw new Error('Reference not found in this conversation.')
    return JSON.parse(row.value) as T
  }

  updateHandle(scope: ConversationScope, category: string, ref: string, value: unknown) {
    this.resolve(scope, category, ref)
    this.db.prepare('UPDATE handles SET value=? WHERE ref=?').run(JSON.stringify(value), ref)
  }

  removeExpiredHandles(category: string) {
    this.db.prepare("DELETE FROM handles WHERE category=? AND json_extract(value,'$.expiresAt')<=?").run(category, Date.now())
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
      text: String(row.text), timestamp: beijingTime(Number(row.time_ms)), images: JSON.parse(String(row.images)),
      direction: row.direction as StoredMessage['direction'], raw: JSON.parse(String(row.raw)), recalled: !!row.recalled,
    }
  }
}
