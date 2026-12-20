import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { beijingOffsetMs } from '../../shared/beijingTime.js'
import { repeatOptions, type Repeat } from '../../shared/conversationData.js'

export const repeatSchema = z.enum(repeatOptions).optional().describe('Repeat from the scheduled Beijing time. Omit to keep the current rule on update. Use once to stop repeating after the next occurrence. Monthly schedules use the last day of shorter months.')

const hour = 3_600_000
const intervals = { hourly: hour, daily: 24 * hour, weekly: 7 * 24 * hour }

function nextTime(at: number, repeat: Repeat, anchor: number, now: number) {
  if (repeat === 'once') return at
  if (repeat !== 'monthly') {
    const interval = intervals[repeat]
    const elapsed = Math.max(0, now - at)
    return at + (Math.floor(elapsed / interval) + 1) * interval
  }
  const day = new Date(anchor + beijingOffsetMs).getUTCDate()
  const current = new Date(Math.max(now, at) + beijingOffsetMs)
  const next = new Date(at + beijingOffsetMs)
  function inMonth(month: number) {
    next.setUTCFullYear(current.getUTCFullYear(), month + 1, 0)
    next.setUTCDate(Math.min(day, next.getUTCDate()))
    return next.getTime() - beijingOffsetMs
  }
  const candidate = inMonth(current.getUTCMonth())
  return candidate > Math.max(now, at) ? candidate : inMonth(current.getUTCMonth() + 1)
}

export function initializeSchedule(db: DatabaseSync, table: 'scheduled_messages' | 'model_tasks') {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name)
  if (!columns.includes('version')) db.exec(`ALTER TABLE ${table} ADD COLUMN version INTEGER NOT NULL DEFAULT 0`)
  if (!columns.includes('repeat')) db.exec(`ALTER TABLE ${table} ADD COLUMN repeat TEXT NOT NULL DEFAULT 'once'`)
  if (!columns.includes('anchor_at')) db.exec(`ALTER TABLE ${table} ADD COLUMN anchor_at INTEGER`)
  db.function('next_occurrence', (at, repeat, anchor, now) => nextTime(Number(at), repeat as Repeat, Number(anchor ?? at), Number(now)))
}
