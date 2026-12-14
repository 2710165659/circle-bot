import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { workspaceSkills } from '../index.js'

test('workspace provider loads all local skills and isolates identical group and private targets', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-workspaces-'))
  const controller = new AbortController()
  t.after(async () => {
    controller.abort()
    await rm(root, { recursive: true, force: true })
  })
  const group = join(root, 'group-123-user')
  const direct = join(root, 'private-123-user')
  async function install(cwd, name, description) {
    const directory = join(cwd, 'skills', name)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n${description}`)
  }
  await install(group, 'shared-name', 'Group only')
  await install(group, 'second', 'Second skill')
  await install(direct, 'shared-name', 'Private only')
  const ctx = { get() {}, inject() {}, logger: console }
  const provider = workspaceSkills(ctx, { signal: controller.signal, invalidate() {} })
  const [groupSkills, directSkills] = await Promise.all([provider.list({ cwd: group }), provider.list({ cwd: direct })])
  assert.deepEqual(groupSkills.map(item => item.name).sort(), ['second', 'shared-name'])
  assert.deepEqual(directSkills.map(item => item.name), ['shared-name'])
  const skill = await provider.get(directSkills[0], { cwd: direct })
  assert.equal(skill.content.trim(), 'Private only')
  assert.deepEqual(await provider.list({}), [])
})
