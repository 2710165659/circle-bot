import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { join, relative, resolve, isAbsolute } from 'node:path'

export function workspaceOptions(workspaces, data, home) {
  const file = join(data, 'db', 'messages.sqlite')
  const db = existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : undefined
  try {
    return workspaces.map(workspace => {
      const child = relative(resolve(home, 'chat'), resolve(workspace.path))
      const source = !isAbsolute(child) && !/[\\/]/.test(child) && /^(group|private)-(\d+)-([\w-]+)$/.exec(child)
      let name
      if (source && db) {
        const [, kind, appId, target] = source
        const remark = db.prepare('SELECT remark FROM conversation_labels WHERE app_id=? AND kind=? AND target=?').get(appId, kind, target)?.remark
        const row = db.prepare(`SELECT CASE kind WHEN 'group' THEN COALESCE(
          NULLIF(TRIM(json_extract(raw, '$.group_name')), ''), NULLIF(TRIM(json_extract(raw, '$.group.name')), '')
          ) ELSE NULLIF(NULLIF(nickname, '未提供昵称'), '') END AS name
          FROM messages WHERE app_id=? AND kind=? AND target=? AND direction='received'
          AND COALESCE(json_extract(raw, '$.author.bot'), 0)=0 ORDER BY name IS NULL,row_id DESC LIMIT 1`).get(appId, kind, target)
        name = remark || row?.name || (kind === 'group' ? `群聊 · ${target.slice(0, 6)}` : `私聊 · ${target.slice(-6)}`)
      }
      return { workspaceId: workspace.id, path: workspace.path, name: name ? `${name}（${workspace.title}）` : workspace.title }
    })
  } finally { db?.close() }
}
