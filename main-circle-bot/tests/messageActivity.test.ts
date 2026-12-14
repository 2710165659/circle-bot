import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { messageActivity } from '../server/storage/messageActivity.js'

test('七日收发统计按上海自然日和机器人隔离，分别去重群聊和私聊', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE messages (app_id TEXT, time_ms INTEGER, direction TEXT, kind TEXT, target TEXT)')
  const add = db.prepare('INSERT INTO messages VALUES (?, ?, ?, ?, ?)')
  const midnight = Date.parse('2026-12-14T00:00:00+08:00')
  const start = midnight - 6 * 86_400_000
  add.run('1', start - 1, 'sent', 'group', 'a')
  add.run('1', start, 'received', 'group', 'a')
  add.run('1', midnight - 1, 'sent', 'group', 'b')
  add.run('1', midnight, 'received', 'group', 'a')
  add.run('1', midnight + 1, 'sent', 'group', 'a')
  add.run('1', midnight + 2, 'received', 'private', 'a')
  add.run('2', midnight, 'received', 'private', 'b')
  const days = messageActivity(db, '1', midnight + 2)
  assert.equal(days.length, 7)
  assert.deepEqual(days[0], { date: '2026-12-08', received: 1, sent: 0, groups: 1, people: 0 })
  assert.equal(days[5].sent, 1)
  assert.deepEqual(days[6], { date: '2026-12-14', received: 2, sent: 1, groups: 1, people: 1 })
  assert.ok(messageActivity(db, null, midnight).every(day => !day.received && !day.sent))
})
