import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { maxMemories, type ConversationMemory, type ModelTask, type Repeat } from '../../shared/conversationData.js'
import { beijingTime } from '../../shared/beijingTime.js'
import { initializeSchedule } from './schedule.js'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'

function key({ appId, kind, target }: ConversationScope) {
  return [appId, kind, target] as const
}

export class ConversationData {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        content TEXT NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memory_scope ON memories(app_id,kind,target);
      CREATE TABLE IF NOT EXISTS model_tasks (
        id TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        prompt TEXT NOT NULL, due_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        finished_at INTEGER, error TEXT
      );
      CREATE INDEX IF NOT EXISTS model_task_due ON model_tasks(app_id,status,due_at);
      CREATE INDEX IF NOT EXISTS model_task_scope ON model_tasks(app_id,kind,target);
    `)
    initializeSchedule(db, 'model_tasks')
  }

  memories(scope: ConversationScope | { appId: string }) {
    const filter = 'kind' in scope ? 'AND kind=? AND target=?' : ''
    const args = 'kind' in scope ? key(scope) : [scope.appId]
    return this.db.prepare(`SELECT id,kind,target,content,updated_at AS updatedAt FROM memories
      WHERE app_id=? ${filter} ORDER BY updated_at DESC,rowid DESC`).all(...args) as unknown as ConversationMemory[]
  }

  modelMemories(scope: ConversationScope) {
    return this.memories(scope).map(({ id, content, updatedAt }) => ({ id, content, updatedAt: beijingTime(updatedAt) }))
  }

  addMemory(scope: ConversationScope, content: string) {
    const id = randomUUID()
    const result = this.db.prepare(`INSERT INTO memories SELECT ?,?,?,?,?,?
      WHERE (SELECT count(*) FROM memories WHERE app_id=? AND kind=? AND target=?) < ?`)
      .run(id, ...key(scope), content, Date.now(), ...key(scope), maxMemories)
    if (!result.changes) throw new Error('Memory is full. Merge or delete an existing entry first.')
    return { id }
  }

  updateMemory(scope: ConversationScope, id: string, content: string, updatedAt?: number) {
    const result = this.db.prepare(`UPDATE memories SET content=?,updated_at=max(?,updated_at+1)
      WHERE id=? AND app_id=? AND kind=? AND target=? AND updated_at=coalesce(?,updated_at)`)
      .run(content, Date.now(), id, ...key(scope), updatedAt ?? null)
    if (!result.changes) throw new Error('Memory not found in this conversation.')
    return { id, updated: true }
  }

  deleteMemory(scope: ConversationScope, id: string, updatedAt?: number) {
    const result = this.db.prepare(`DELETE FROM memories WHERE id=? AND app_id=? AND kind=? AND target=?
      AND updated_at=coalesce(?,updated_at)`).run(id, ...key(scope), updatedAt ?? null)
    if (!result.changes) throw new Error('Memory not found in this conversation.')
    return { id, deleted: true }
  }

  tasks(scope: ConversationScope | { appId: string }) {
    const filter = 'kind' in scope ? 'AND kind=? AND target=?' : ''
    const args = 'kind' in scope ? key(scope) : [scope.appId]
    return this.db.prepare(`SELECT id,kind,target,prompt,due_at AS dueAt,repeat,version,status,finished_at AS finishedAt,error FROM model_tasks
      WHERE app_id=? ${filter} ORDER BY status='pending' DESC,CASE WHEN status='pending' THEN due_at ELSE -due_at END,rowid`).all(...args) as unknown as ModelTask[]
  }

  saveTask(scope: ConversationScope, prompt: string | undefined, at: string | undefined, id?: string, options: { repeat?: Repeat; version?: number } = {}) {
    const { repeat, version } = options
    const dueAt = at ? Date.parse(at) : null
    if (dueAt !== null && (!Number.isFinite(dueAt) || dueAt <= Date.now())) throw new Error('Choose a future time with a time zone.')
    if (id) {
      const task = this.db.prepare(`UPDATE model_tasks SET prompt=coalesce(?,prompt),
        anchor_at=CASE WHEN due_at<>? OR repeat<>? THEN NULL ELSE anchor_at END,
        due_at=coalesce(?,due_at),repeat=coalesce(?,repeat),version=version+1
        WHERE id=? AND app_id=? AND kind=? AND target=? AND status='pending' AND version=coalesce(?,version)
        RETURNING due_at,repeat`).get(prompt ?? null, dueAt, repeat ?? null, dueAt, repeat ?? null, id, ...key(scope), version ?? null)
      if (!task) throw new Error('Pending task not found in this conversation.')
      return { id, updated: true, at: beijingTime(Number(task.due_at)), repeat: task.repeat }
    }
    if (!prompt || !dueAt) throw new Error('Provide a task prompt and a scheduled time.')
    const taskId = randomUUID()
    this.db.prepare('INSERT INTO model_tasks(id,app_id,kind,target,prompt,due_at,repeat) VALUES (?,?,?,?,?,?,?)')
      .run(taskId, ...key(scope), prompt, dueAt, repeat ?? 'once')
    return { id: taskId, at: beijingTime(dueAt), repeat: repeat ?? 'once' }
  }

  deleteTask(scope: ConversationScope, id: string, status: Exclude<ModelTask['status'], 'running'> = 'pending', version?: number) {
    const result = this.db.prepare(`DELETE FROM model_tasks WHERE id=? AND app_id=? AND kind=? AND target=? AND status=? AND version=coalesce(?,version)`)
      .run(id, ...key(scope), status, version ?? null)
    if (!result.changes) throw new Error('Task not found in this conversation or its status has changed.')
    return { id, deleted: true }
  }

  recoverInterrupted() {
    for (const row of this.db.prepare("SELECT id FROM model_tasks WHERE status='running'").all()) {
      this.finish(String(row.id), 'Service interrupted')
    }
  }

  claim(appId: string, now = Date.now()) {
    const row = this.db.prepare(`UPDATE model_tasks SET status='running' WHERE id=(
      SELECT id FROM model_tasks WHERE app_id=? AND status='pending' AND due_at<=? ORDER BY due_at,rowid LIMIT 1
    ) RETURNING id,kind,target,prompt,due_at,repeat`).get(appId, now)
    if (!row) return
    const scope: ConversationScope = { appId, kind: row.kind as ConversationScope['kind'], target: String(row.target) }
    return { scope, id: String(row.id), prompt: String(row.prompt), at: beijingTime(Number(row.due_at)), repeat: row.repeat }
  }

  finish(id: string, error?: string) {
    const now = Date.now()
    this.db.prepare(`UPDATE model_tasks SET status=CASE WHEN repeat='once' THEN ? ELSE 'pending' END,
      anchor_at=coalesce(anchor_at,due_at),due_at=next_occurrence(due_at,repeat,anchor_at,?),
      finished_at=?,error=?,version=version+1 WHERE id=? AND status='running'`)
      .run(error ? 'failed' : 'completed', now, now, error ?? null, id)
  }
}
