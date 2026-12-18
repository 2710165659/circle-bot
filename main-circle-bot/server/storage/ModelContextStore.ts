import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDirectory } from '../config/paths.js'
import type { DatabaseSync } from 'node:sqlite'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { ChatEntry } from '../custom-agent/GroupAgent.js'

export class ModelContextStore {
  constructor(private readonly db: DatabaseSync, private readonly archives = join(dataDirectory, 'model-history')) {
    db.exec('CREATE TABLE IF NOT EXISTS model_contexts (scope TEXT PRIMARY KEY, entries TEXT NOT NULL)')
  }
  read(scope: ConversationScope): ChatEntry[] | undefined {
    const row = this.db.prepare('SELECT entries FROM model_contexts WHERE scope=?').get(JSON.stringify(scope))
    return row ? JSON.parse(String(row.entries)) : undefined
  }
  archive(scope: ConversationScope, reason: 'new' | 'compact', entries: readonly ChatEntry[]) {
    if (!entries.length) return
    const archivedAt = new Date().toISOString()
    const name = `${archivedAt.replaceAll(':', '-')}-${reason}-${randomUUID()}.json`
    const file = join(this.archives, name)
    const temporary = `${file}.tmp`
    mkdirSync(this.archives, { recursive: true })
    try {
      writeFileSync(temporary, JSON.stringify({ scope, reason, archivedAt, entries }), { flag: 'wx', mode: 0o600, flush: true })
      renameSync(temporary, file)
    } finally { rmSync(temporary, { force: true }) }
  }
  write(scope: ConversationScope, entries: readonly ChatEntry[]) {
    this.db.prepare('INSERT INTO model_contexts(scope,entries) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET entries=excluded.entries').run(JSON.stringify(scope), JSON.stringify(entries))
  }
}
