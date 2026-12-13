import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { SkillLibrary } from '../server/storage/SkillLibrary.js'

test('uploaded skill ZIP mounts with its SKILL.md name and resources into isolated DSH workspace skills', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-skill-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new SkillLibrary(join(root, 'library'), join(root, 'dsh-skills'))
  const archive = zipSync({
    'package/SKILL.md': strToU8('---\nname: sample-skill\ndescription: sample description\n---\n\nInstructions'),
    'package/references/help.md': strToU8('reference content'),
    '../escape.txt': strToU8('ignored'),
  })
  const saved = await library.save({ name: 'upload-name', filename: 'upload.zip', content: Buffer.from(archive).toString('base64') })
  assert.equal(saved.name, 'sample-skill')
  assert.equal(saved.description, 'sample description')
  const workspace = join(root, 'workspace')
  await mkdir(workspace)
  await library.mountWorkspace([saved.id], workspace)
  const skillRoot = join(workspace, 'skills', saved.id)
  assert.equal(await readFile(join(skillRoot, 'SKILL.md'), 'utf8'), '---\nname: sample-skill\ndescription: sample description\n---\n\nInstructions')
  assert.equal(await readFile(join(skillRoot, 'references', 'help.md'), 'utf8'), 'reference content')
  await assert.rejects(readFile(join(workspace, 'escape.txt')))
  await library.mountWorkspace([], workspace)
  assert.deepEqual(await readdir(join(workspace, 'skills')), [])
})

