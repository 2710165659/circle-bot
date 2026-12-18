import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function workspaceRemarks(workspaces, data, home) {
  if (!data || !home || !workspaces.length) return {}
  const file = join(data, 'db', 'messages.sqlite')
  if (!existsSync(file)) return {}
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const root = join(home, 'chat')
    const label = db.prepare('SELECT remark FROM conversation_labels WHERE app_id=? AND kind=? AND target=?')
    const nickname = db.prepare(`SELECT nickname FROM messages
      WHERE app_id=? AND kind='private' AND target=? AND direction='received'
        AND trim(nickname) NOT IN ('', '未提供昵称') AND coalesce(json_extract(raw, '$.author.bot'), 0)=0
      ORDER BY row_id DESC LIMIT 1`)
    const remarks = {}
    for (const item of workspaces) {
      const match = /^(private|group)-(\d+)-([^/\\]+)$/.exec(relative(root, item.path))
      if (!match) continue
      const [, kind, appId, target] = match
      const remark = label.get(appId, kind, target)?.remark.trim()
      const name = remark || (kind === 'private' && nickname.get(appId, target)?.nickname.trim())
      if (name) remarks[item.id] = name
    }
    return remarks
  } finally {
    db.close()
  }
}
