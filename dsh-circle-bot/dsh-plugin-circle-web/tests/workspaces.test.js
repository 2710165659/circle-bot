import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceRemarks } from '../workspaces.js'

test('workspace remarks are scoped by bot, conversation kind and chat directory', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-workspace-'))
  await mkdir(join(directory, 'db'))
  const db = new DatabaseSync(join(directory, 'db', 'messages.sqlite'))
  t.after(async () => {
    db.close()
    await rm(directory, { recursive: true, force: true })
  })
  db.exec(`CREATE TABLE conversation_labels(app_id TEXT,kind TEXT,target TEXT,remark TEXT);
    CREATE TABLE messages(row_id INTEGER PRIMARY KEY,app_id TEXT,kind TEXT,target TEXT,nickname TEXT,direction TEXT,raw TEXT);
    INSERT INTO messages VALUES (1,'123','private','same','旧昵称','received','{}'),(2,'123','private','same','昵称','received','{}'),
      (3,'123','private','same','未提供昵称','received','{}'),(4,'123','group','same','群成员','received','{}'),
      (5,'456','private','same','另一个人','received','{}'),(6,'456','private','same','机器人','sent','{}');
    INSERT INTO conversation_labels VALUES('123','private','same','我的朋友'),('456','private','same','  ')`)
  const workspaces = ['private-123-same', 'group-123-same', 'private-456-same', 'default-workspace'].map((title, index) => ({ id: String(index), title, path: join(directory, 'chat', title) }))
  workspaces.push({ id: 'other', path: join(directory, 'other', 'private-123-same') })
  assert.deepEqual(workspaceRemarks(workspaces, directory, directory), { 0: '我的朋友', 2: '另一个人' })
  db.exec("DELETE FROM conversation_labels WHERE app_id='123'")
  assert.deepEqual(workspaceRemarks(workspaces, directory, directory), { 0: '昵称', 2: '另一个人' })
})
