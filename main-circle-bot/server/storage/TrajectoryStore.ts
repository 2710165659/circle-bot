import type { DatabaseSync } from 'node:sqlite'
import { beijingTime } from '../../shared/beijingTime.js'
import type { TrajectoryDetail, TrajectoryEvent } from '../../shared/Trajectory.js'
import { modelOutputSections } from '../../shared/trajectoryResponse.js'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'

export class TrajectoryStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS trajectory_events (
        id INTEGER PRIMARY KEY, message_ref TEXT NOT NULL REFERENCES messages(ref),
        kind TEXT NOT NULL, timestamp TEXT NOT NULL, step INTEGER,
        preview TEXT NOT NULL, status TEXT, duration_ms REAL, detail TEXT NOT NULL, usage TEXT
      );
      CREATE INDEX IF NOT EXISTS trajectory_message ON trajectory_events(message_ref,id);
      CREATE INDEX IF NOT EXISTS trajectory_prompt ON trajectory_events(message_ref,id) WHERE kind='prompt';
    `)
    if (!db.prepare("SELECT 1 FROM pragma_table_info('trajectory_events') WHERE name='usage'").get()) {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.exec(`
          ALTER TABLE trajectory_events ADD COLUMN usage TEXT;
          UPDATE trajectory_events SET usage = (
            SELECT json_extract(value, '$.text') FROM json_each(detail, '$.sections')
            WHERE json_extract(value, '$.label') = 'Token 用量' LIMIT 1
          ) WHERE kind='request' AND timestamp >= strftime('%Y-%m-%d', 'now', '-7 days');
          COMMIT;
        `)
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
    db.exec('CREATE INDEX IF NOT EXISTS trajectory_usage ON trajectory_events(timestamp, message_ref, usage) WHERE usage IS NOT NULL')
  }

  append(ref: string, event: Omit<TrajectoryEvent, 'id' | 'timestamp'>, detail: TrajectoryDetail) {
    const result = this.db.prepare(`INSERT INTO trajectory_events (message_ref,kind,timestamp,step,preview,status,duration_ms,detail)
      VALUES (?,?,?,?,?,?,?,?)`).run(ref, event.kind, new Date().toISOString(), event.step ?? null,
      event.preview.slice(0, 200), event.status ?? null, event.durationMs ?? null, JSON.stringify(detail))
    return Number(result.lastInsertRowid)
  }

  complete(id: number, durationMs: number, status: TrajectoryEvent['status'], detail: TrajectoryDetail) {
    const usage = detail.sections.find(section => section.label === 'Token 用量')?.text
    this.db.prepare('UPDATE trajectory_events SET duration_ms=?, status=?, detail=?, usage=? WHERE id=?')
      .run(durationMs, status ?? null, JSON.stringify(detail), usage ?? null, id)
  }

  previousPrompt(refs: readonly string[]) {
    if (!refs.length) return
    const row = this.db.prepare(`SELECT (SELECT group_concat(json_extract(value,'$.text'), char(10,10) ORDER BY key)
      FROM json_each(detail,'$.sections')) AS prompt FROM trajectory_events
      WHERE kind='prompt' AND message_ref IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 1`).get(JSON.stringify(refs))
    return typeof row?.prompt === 'string' ? row.prompt : undefined
  }

  summaries(refs: string[]) {
    const byMessage = new Map<string, TrajectoryEvent[]>()
    if (!refs.length) return byMessage
    const calls = new Map<string, TrajectoryEvent>()
    const rows = this.db.prepare(`SELECT id,message_ref,kind,timestamp,step,preview,status,duration_ms,
      CASE WHEN kind='tool-result' OR (kind='tool-call' AND duration_ms IS NULL)
        THEN json_extract(detail,'$.sections[#-1].text') END AS call_id
      FROM trajectory_events WHERE kind NOT IN ('output','thinking') AND message_ref IN (SELECT value FROM json_each(?)) ORDER BY id`).all(JSON.stringify(refs))
    for (const row of rows) {
      const ref = String(row.message_ref)
      const callKey = typeof row.call_id === 'string' ? JSON.stringify([ref, row.step, row.call_id]) : undefined
      const durationMs = row.duration_ms == null ? undefined : Number(row.duration_ms)
      const status = (row.status ?? undefined) as TrajectoryEvent['status']
      if (row.kind === 'tool-result' && callKey) {
        const call = calls.get(callKey)
        if (call) {
          call.durationMs = durationMs ?? Math.max(0, Date.parse(String(row.timestamp)) - Date.parse(call.timestamp))
          call.status = status
          calls.delete(callKey)
          continue
        }
      }
      const event: TrajectoryEvent = { id: Number(row.id), kind: row.kind === 'tool-result' ? 'tool-call' : row.kind as TrajectoryEvent['kind'],
        timestamp: beijingTime(Date.parse(String(row.timestamp))), step: row.step == null ? undefined : Number(row.step),
        preview: String(row.preview), status, durationMs }
      if (row.kind === 'tool-call' && callKey) calls.set(callKey, event)
      const events = byMessage.get(ref) ?? []
      events.push(event)
      byMessage.set(ref, events)
    }
    return byMessage
  }

  detail(scope: ConversationScope, id: number, refs: string[]) {
    if (!refs.length) return
    const row = this.db.prepare(`SELECT t.kind,t.message_ref,t.step,t.duration_ms,t.detail FROM trajectory_events t JOIN messages m ON m.ref=t.message_ref
      WHERE t.id=? AND m.app_id=? AND m.kind=? AND m.target=? AND t.message_ref IN (SELECT value FROM json_each(?))`)
      .get(id, scope.appId, scope.kind, scope.target, JSON.stringify(refs))
    if (!row) return
    const detail = JSON.parse(String(row.detail)) as TrajectoryDetail
    if (row.kind === 'request' && !detail.sections.some(section => section.label === '模型输出')) {
      const responses = this.db.prepare(`SELECT kind,preview,CASE WHEN kind='output' THEN detail END AS detail FROM trajectory_events
        WHERE message_ref=? AND step IS ? AND kind IN ('output','tool-call') AND id>? ORDER BY id`).all(row.message_ref, row.step, id)
      const tools = responses.filter(response => response.kind === 'tool-call').map(response => String(response.preview))
      if (row.duration_ms != null || responses.length) {
        const text = responses.flatMap(response => response.detail == null ? [] : (JSON.parse(String(response.detail)) as TrajectoryDetail).sections).map(section => section.text).join('\n\n')
        detail.sections.push(...modelOutputSections(text, tools))
      }
    }
    if (row.kind === 'tool-call' && row.duration_ms == null) {
      const callId = detail.sections.at(-1)
      if (callId?.label !== '调用 ID') return detail
      const result = this.db.prepare(`SELECT detail FROM trajectory_events
        WHERE message_ref=? AND step IS ? AND kind='tool-result' AND id>? AND json_extract(detail,'$.sections[#-1].text')=?
        ORDER BY id LIMIT 1`).get(row.message_ref, row.step, id, callId.text)
      if (result) {
        const { sections, images } = JSON.parse(String(result.detail)) as TrajectoryDetail
        detail.sections.push(...sections.slice(1, -1))
        detail.images = images
      }
    }
    return detail
  }
}
