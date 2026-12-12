import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceOptions } from '../workspaces.js'

test('workspace labels use management remarks and names scoped by bot and conversation kind', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-workspace-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'db'))
  const db = new DatabaseSync(join(directory, 'db', 'messages.sqlite'))
  db.exec(`CREATE TABLE messages(row_id INTEGER PRIMARY KEY,app_id TEXT,kind TEXT,target TEXT,direction TEXT,nickname TEXT,raw TEXT);
    CREATE TABLE conversation_labels(app_id TEXT,kind TEXT,target TEXT,remark TEXT);
    INSERT INTO messages VALUES(1,'123','private','same','received','小明','{}'),(2,'123','group','same','received','成员','{"group_name":"测试群"}'),(3,'456','private','same','received','其他用户','{}');
    INSERT INTO conversation_labels VALUES('123','private','same','我的朋友')`)
  db.close()
  const workspaces = ['private-123-same', 'group-123-same', 'private-456-same', 'default-workspace'].map((title, index) => ({ id: String(index), title, path: join(directory, 'chat', title) }))
  assert.deepEqual(workspaceOptions(workspaces, directory, directory).map(item => item.name), ['我的朋友（private-123-same）', '测试群（group-123-same）', '其他用户（private-456-same）', 'default-workspace'])
})
