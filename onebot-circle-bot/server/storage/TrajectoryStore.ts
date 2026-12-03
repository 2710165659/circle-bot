import type { DatabaseSync } from 'node:sqlite'
import type { TrajectoryDetail, TrajectoryEvent } from '../../shared/Trajectory.js'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'

export class TrajectoryStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS trajectory_events (
        id INTEGER PRIMARY KEY, message_ref TEXT NOT NULL REFERENCES messages(ref),
        kind TEXT NOT NULL, timestamp TEXT NOT NULL, step INTEGER,
        preview TEXT NOT NULL, status TEXT, duration_ms REAL, detail TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trajectory_message ON trajectory_events(message_ref,id);
      CREATE INDEX IF NOT EXISTS trajectory_prompt ON trajectory_events(message_ref,id) WHERE kind='prompt';
    `)
  }

  append(ref: string, event: Omit<TrajectoryEvent, 'id' | 'timestamp'>, detail: TrajectoryDetail) {
    const result = this.db.prepare(`INSERT INTO trajectory_events (message_ref,kind,timestamp,step,preview,status,duration_ms,detail)
      VALUES (?,?,?,?,?,?,?,?)`).run(ref, event.kind, new Date().toISOString(), event.step ?? null,
      event.preview.slice(0, 200), event.status ?? null, event.durationMs ?? null, JSON.stringify(detail))
    return Number(result.lastInsertRowid)
  }

  completeRequest(id: number, durationMs: number, status: TrajectoryEvent['status'], detail: TrajectoryDetail) {
    this.db.prepare('UPDATE trajectory_events SET duration_ms=?, status=?, detail=? WHERE id=?')
      .run(durationMs, status ?? null, JSON.stringify(detail), id)
  }

  previousPrompt(refs: readonly string[]) {
    if (!refs.length) return
    const row = this.db.prepare(`SELECT json_extract(detail,'$.sections[0].text') AS prompt FROM trajectory_events
      WHERE kind='prompt' AND message_ref IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 1`).get(JSON.stringify(refs))
    return typeof row?.prompt === 'string' ? row.prompt : undefined
  }

  summaries(refs: string[]) {
    const byMessage = new Map<string, TrajectoryEvent[]>()
    if (!refs.length) return byMessage
    const rows = this.db.prepare(`SELECT id,message_ref,kind,timestamp,step,preview,status,duration_ms FROM trajectory_events
      WHERE message_ref IN (SELECT value FROM json_each(?)) ORDER BY id`).all(JSON.stringify(refs))
    for (const row of rows) {
      const ref = String(row.message_ref)
      const events = byMessage.get(ref) ?? []
      events.push({ id: Number(row.id), kind: row.kind as TrajectoryEvent['kind'], timestamp: String(row.timestamp),
        step: row.step == null ? undefined : Number(row.step), preview: String(row.preview),
        status: (row.status ?? undefined) as TrajectoryEvent['status'], durationMs: row.duration_ms == null ? undefined : Number(row.duration_ms) })
      byMessage.set(ref, events)
    }
    return byMessage
  }

  detail(scope: ConversationScope, id: number, refs: string[]) {
    if (!refs.length) return
    const row = this.db.prepare(`SELECT t.detail FROM trajectory_events t JOIN messages m ON m.ref=t.message_ref
      WHERE t.id=? AND m.app_id=? AND m.kind=? AND m.target=? AND t.message_ref IN (SELECT value FROM json_each(?))`)
      .get(id, scope.appId, scope.kind, scope.target, JSON.stringify(refs))
    return row ? JSON.parse(String(row.detail)) as TrajectoryDetail : undefined
  }
}
