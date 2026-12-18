import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { maxMemories, type ConversationMemory, type ModelTask } from '../../shared/conversationData.js'
import { beijingTime } from '../../shared/beijingTime.js'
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
    return this.db.prepare(`SELECT id,kind,target,prompt,due_at AS dueAt,status,finished_at AS finishedAt,error FROM model_tasks
      WHERE app_id=? ${filter} ORDER BY status='pending' DESC,CASE WHEN status='pending' THEN due_at ELSE -due_at END,rowid`).all(...args) as unknown as ModelTask[]
  }

  saveTask(scope: ConversationScope, prompt: string | undefined, at: string | undefined, id?: string) {
    const dueAt = at ? Date.parse(at) : null
    if (dueAt !== null && (!Number.isFinite(dueAt) || dueAt <= Date.now())) throw new Error('Choose a future time with a time zone.')
    if (id) {
      const task = this.db.prepare(`UPDATE model_tasks SET prompt=coalesce(?,prompt),due_at=coalesce(?,due_at)
        WHERE id=? AND app_id=? AND kind=? AND target=? AND status='pending' RETURNING due_at`).get(prompt ?? null, dueAt, id, ...key(scope))
      if (!task) throw new Error('Pending task not found in this conversation.')
      return { id, updated: true, at: beijingTime(Number(task.due_at)) }
    }
    if (!prompt || !dueAt) throw new Error('Provide a task prompt and a scheduled time.')
    const taskId = randomUUID()
    this.db.prepare('INSERT INTO model_tasks(id,app_id,kind,target,prompt,due_at) VALUES (?,?,?,?,?,?)')
      .run(taskId, ...key(scope), prompt, dueAt)
    return { id: taskId, at: beijingTime(dueAt) }
  }

  deleteTask(scope: ConversationScope, id: string, status: Exclude<ModelTask['status'], 'running'> = 'pending') {
    const result = this.db.prepare(`DELETE FROM model_tasks WHERE id=? AND app_id=? AND kind=? AND target=? AND status=?`).run(id, ...key(scope), status)
    if (!result.changes) throw new Error('Task not found in this conversation or its status has changed.')
    return { id, deleted: true }
  }

  recoverInterrupted() {
    this.db.prepare("UPDATE model_tasks SET status='failed',finished_at=?,error='Service interrupted' WHERE status='running'").run(Date.now())
  }

  claim(appId: string, now = Date.now()) {
    const row = this.db.prepare(`UPDATE model_tasks SET status='running' WHERE id=(
      SELECT id FROM model_tasks WHERE app_id=? AND status='pending' AND due_at<=? ORDER BY due_at,rowid LIMIT 1
    ) RETURNING id,kind,target,prompt,due_at`).get(appId, now)
    if (!row) return
    const scope: ConversationScope = { appId, kind: row.kind as ConversationScope['kind'], target: String(row.target) }
    return { scope, id: String(row.id), prompt: String(row.prompt), at: beijingTime(Number(row.due_at)) }
  }

  finish(id: string, error?: string) {
    this.db.prepare(`UPDATE model_tasks SET status=?,finished_at=?,error=? WHERE id=? AND status='running'`)
      .run(error ? 'failed' : 'completed', Date.now(), error ?? null, id)
  }
}
