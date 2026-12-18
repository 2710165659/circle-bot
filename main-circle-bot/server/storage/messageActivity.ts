import type { DatabaseSync } from 'node:sqlite'
import type { ActivityDay, TokenDay } from '../../shared/ManagementStatus.js'
import { beijingOffsetMs } from '../../shared/beijingTime.js'

const day = 86_400_000

export function week(now: number) {
  const start = Math.floor((now + beijingOffsetMs) / day) * day - beijingOffsetMs - 6 * day
  const dates = Array.from({ length: 7 }, (_, index) => new Date(start + index * day + beijingOffsetMs).toISOString().slice(0, 10))
  return { start, dates }
}

export function messageActivity(db: DatabaseSync, appId: string | null, now = Date.now()): ActivityDay[] {
  const { start, dates } = week(now)
  const days = dates.map(date => ({ date, received: 0, sent: 0, groups: 0, people: 0 }))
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

export function tokenActivity(db: DatabaseSync, appId: string | null, now = Date.now()): TokenDay[] {
  const { start, dates } = week(now)
  const days = dates.map(date => ({ date, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 }))
  if (!appId) return days
  const rows = db.prepare(`
    WITH usage_data AS (
      SELECT date(t.timestamp, '+8 hours') AS local_date,
        COALESCE(json_extract(t.usage, '$.input'), 0) AS input,
        COALESCE(json_extract(t.usage, '$.output'), 0) AS output,
        COALESCE(json_extract(t.usage, '$.cacheRead'), 0) AS cacheRead,
        COALESCE(json_extract(t.usage, '$.cacheWrite'), 0) AS cacheWrite,
        json_extract(t.usage, '$.total') AS total
      FROM trajectory_events t JOIN messages m ON m.ref = t.message_ref
      WHERE t.usage IS NOT NULL AND json_valid(t.usage) AND t.timestamp BETWEEN ? AND ? AND m.app_id = ?
    )
    SELECT local_date, SUM(input) AS input, SUM(output) AS output, SUM(cacheRead) AS cacheRead,
      SUM(cacheWrite) AS cacheWrite, COUNT(*) AS requests,
      SUM(COALESCE(NULLIF(total, 0), input + output + cacheRead + cacheWrite)) AS total
    FROM usage_data GROUP BY local_date
  `).all(new Date(start).toISOString(), new Date(now).toISOString(), appId)
  for (const { local_date, ...counts } of rows) {
    const bucket = days.find(item => item.date === local_date)
    if (bucket) Object.assign(bucket, counts)
  }
  return days
}
