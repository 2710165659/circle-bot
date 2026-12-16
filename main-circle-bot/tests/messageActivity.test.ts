import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { messageActivity, tokenActivity } from '../server/storage/messageActivity.js'
import { TrajectoryStore } from '../server/storage/TrajectoryStore.js'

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

test('七天用量回填已有请求，按请求时间和账号汇总，每步仅计一次', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE messages (ref TEXT PRIMARY KEY, app_id TEXT);
    INSERT INTO messages VALUES ('a','1'), ('b','2');
    CREATE TABLE trajectory_events (
      id INTEGER PRIMARY KEY, message_ref TEXT, kind TEXT, timestamp TEXT, step INTEGER,
      preview TEXT, status TEXT, duration_ms REAL, detail TEXT
    );
  `)
  const midnight = Math.floor((Date.now() + 28800000) / 86400000) * 86400000 - 28800000
  const detail = { sections: [{ label: 'Token 用量', text: JSON.stringify({ input: 11, cacheRead: 6, cacheWrite: 2, output: 5 }) }] }
  const old = db.prepare('INSERT INTO trajectory_events(message_ref,kind,timestamp,detail) VALUES (?,?,?,?)')
  for (const ref of ['a', 'b']) old.run(ref, 'request', new Date(midnight - 1).toISOString(), JSON.stringify(detail))
  old.run('a', 'request', new Date(midnight - 6 * 86400000 - 1).toISOString(), JSON.stringify(detail))
  const store = new TrajectoryStore(db)
  const id = store.append('a', { kind: 'request', preview: 'demo' }, { sections: [] })
  store.complete(id, 120, undefined, detail)
  store.complete(id, 120, undefined, detail)
  const days = tokenActivity(db, '1')
  assert.equal(days.length, 7)
  assert.equal(days[5].total, 24)
  assert.equal(days[6].cacheRead, 6)
  assert.equal(days[6].total, 24)
  assert.equal(days.reduce((sum, day) => sum + day.requests, 0), 2)
  assert.ok(tokenActivity(db, null).every(day => day.total === 0))
})
