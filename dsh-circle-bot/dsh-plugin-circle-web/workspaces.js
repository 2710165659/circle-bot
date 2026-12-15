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
    const folders = new Map(workspaces.map(item => [relative(root, item.path), item.id]))
    const remarks = {}
    for (const row of db.prepare('SELECT app_id, kind, target, remark FROM conversation_labels').iterate()) {
      const folder = `${row.kind}-${row.app_id}-${row.target}`
      const id = folders.get(folder)
      if (id && row.remark.trim()) remarks[id] = row.remark.trim()
    }
    return remarks
  } finally {
    db.close()
  }
}
