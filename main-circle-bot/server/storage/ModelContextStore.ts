import type { DatabaseSync } from 'node:sqlite'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'
import type { ChatEntry } from '../custom-agent/GroupAgent.js'

export class ModelContextStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec('CREATE TABLE IF NOT EXISTS model_contexts (scope TEXT PRIMARY KEY, entries TEXT NOT NULL)')
  }
  read(scope: ConversationScope): ChatEntry[] | undefined {
    const row = this.db.prepare('SELECT entries FROM model_contexts WHERE scope=?').get(JSON.stringify(scope))
    return row ? JSON.parse(String(row.entries)) : undefined
  }
  write(scope: ConversationScope, entries: readonly ChatEntry[]) {
    this.db.prepare('INSERT INTO model_contexts(scope,entries) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET entries=excluded.entries').run(JSON.stringify(scope), JSON.stringify(entries))
  }
}
