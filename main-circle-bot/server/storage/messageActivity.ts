import type { DatabaseSync } from 'node:sqlite'
import type { ActivityDay } from '../../shared/ManagementStatus.js'

const day = 86_400_000
const shanghaiOffset = 8 * 3_600_000

export function messageActivity(db: DatabaseSync, appId: string | null, now = Date.now()): ActivityDay[] {
  const start = Math.floor((now + shanghaiOffset) / day) * day - shanghaiOffset - 6 * day
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: new Date(start + index * day + shanghaiOffset).toISOString().slice(0, 10),
    received: 0, sent: 0, groups: 0, people: 0,
  }))
  if (!appId) return days
  const rows = db.prepare(`
    SELECT CAST((time_ms - ?) / ? AS INTEGER) AS bucket,
      SUM(direction = 'received') AS received, SUM(direction = 'sent') AS sent,
      COUNT(DISTINCT CASE WHEN kind = 'group' THEN target END) AS groups,
      COUNT(DISTINCT CASE WHEN kind = 'private' THEN target END) AS people
    FROM messages WHERE app_id = ? AND time_ms BETWEEN ? AND ? GROUP BY bucket
  `).all(start, day, appId, start, now)
  for (const { bucket, ...counts } of rows) Object.assign(days[Number(bucket)], counts)
  return days
}
