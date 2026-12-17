import type { DatabaseSync } from 'node:sqlite'
import { beijingTime } from '../../shared/beijingTime.js'
import { imageUrl } from '../../shared/imageUrl.js'
import type { ConversationContact, ConversationKind } from '../../shared/ConversationContact.js'

interface ContactRow {
  id: string
  kind: ConversationKind
  name: string | null
  remark: string | null
  avatar: string | null
  timestamp: number
  lastSender: string
}

export class ConversationDirectory {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS conversation_labels (
      app_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, remark TEXT NOT NULL,
      PRIMARY KEY(app_id,kind,target)
    )`)
    const columns = db.prepare("PRAGMA table_info(conversation_labels)").all() as Array<{ name: string }>
    if (columns.some(column => column.name === 'name')) db.exec("ALTER TABLE conversation_labels RENAME COLUMN name TO remark")
  }

  list(appId: string): ConversationContact[] {
    const rows = this.db.prepare(`
      WITH history AS (
        SELECT kind, target, nickname, time_ms, row_id,
          CASE kind WHEN 'group' THEN COALESCE(
            NULLIF(TRIM(json_extract(raw, '$.group_name')), ''), NULLIF(TRIM(json_extract(raw, '$.group.name')), '')
          ) ELSE NULLIF(NULLIF(nickname, '未提供昵称'), '') END AS name,
          CASE kind WHEN 'group' THEN COALESCE(
            NULLIF(json_extract(raw, '$.group_avatar'), ''), NULLIF(json_extract(raw, '$.group.avatar'), '')
          ) ELSE avatar END AS avatar
        FROM messages WHERE app_id=? AND direction='received' AND COALESCE(json_extract(raw, '$.author.bot'), 0)=0
      ), contacts AS (
        SELECT kind, target, nickname, time_ms,
          FIRST_VALUE(name) OVER (PARTITION BY kind,target ORDER BY name IS NULL,row_id DESC) AS name,
          FIRST_VALUE(avatar) OVER (PARTITION BY kind,target ORDER BY avatar IS NULL,row_id DESC) AS avatar,
          ROW_NUMBER() OVER (PARTITION BY kind,target ORDER BY time_ms DESC,row_id DESC) AS most_recent
        FROM history
      )
      SELECT c.kind, c.target AS id, c.name, l.remark, c.avatar, c.time_ms AS timestamp, c.nickname AS lastSender
      FROM contacts c LEFT JOIN conversation_labels l ON l.app_id=? AND l.kind=c.kind AND l.target=c.target
      WHERE c.most_recent=1 ORDER BY c.time_ms DESC, c.kind, c.target
    `).all(appId, appId) as unknown as ContactRow[]
    return rows.map(({ id, kind, name, remark, avatar, timestamp, lastSender }) => ({
      id, kind, name: name || (kind === 'group' ? `群聊 · ${id.slice(0, 6)}` : `私聊 · ${id.slice(-6)}`),
      remark: remark || undefined, avatar: imageUrl(avatar), timestamp: beijingTime(timestamp), lastSender, fallbackName: !name,
    }))
  }

  has(appId: string, kind: ConversationKind, id: string) {
    return !!this.db.prepare(`SELECT 1 FROM messages WHERE app_id=? AND kind=? AND target=? AND direction='received'
      AND COALESCE(json_extract(raw, '$.author.bot'), 0)=0 LIMIT 1`).get(appId, kind, id)
  }

  setRemark(appId: string, kind: ConversationKind, id: string, remark: string) {
    if (!this.has(appId, kind, id)) return false
    if (remark) this.db.prepare(`INSERT INTO conversation_labels (app_id,kind,target,remark) VALUES (?, ?, ?, ?)
      ON CONFLICT(app_id,kind,target) DO UPDATE SET remark=excluded.remark`).run(appId, kind, id, remark)
    else this.db.prepare("DELETE FROM conversation_labels WHERE app_id=? AND kind=? AND target=?").run(appId, kind, id)
    return true
  }
}
