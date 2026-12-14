import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { SkillLibrary } from '../server/storage/SkillLibrary.js'
import { BotConfig } from '../server/custom-agent/BotConfig.js'
import { AIConfig } from '../server/custom-agent/AIConfig.js'

test('启动按 ID 保留 Skill 引用，文件名形式的名称从包内声明解析', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-skill-startup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new SkillLibrary(join(root, 'library'))
  await mkdir(library.directory)
  const archive = Buffer.from(zipSync({
    'package/SKILL.md': strToU8('---\nname: actual-name\ndescription: Demo\n---\nInstructions'),
    'package/data.bin': crypto.getRandomValues(new Uint8Array(20000)),
  }))
  const id = crypto.randomUUID()
  const metadata = { id, name: 'upload.zip', filename: 'upload.zip', size: archive.length }
  const file = join(library.directory, `${id}.skill`)
  await writeFile(file, Buffer.concat([Buffer.from(`${JSON.stringify(metadata)}\n`), archive]))
  const config = new BotConfig(root)
  const models = new AIConfig()
  await config.load(models, library)
  config.entries[0].skills = [id]
  await config.save()
  const restored = new BotConfig(root)
  await restored.load(models, library)
  assert.deepEqual(restored.entries[0].skills, [id])
  assert.equal((await library.list())[0].name, 'actual-name')
  assert.deepEqual((await library.read(id)).content, archive)
  await library.mountWorkspace(restored.entries[0].skills, root)
  assert.deepEqual(await readdir(join(root, 'skills')), ['actual-name'])
  await library.save({ id, name: 'renamed' })
  assert.equal((await library.list())[0].name, 'renamed')
})

test('无法解析的名称允许在管理台修正，挂载前仍校验目录名', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-skill-name-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new SkillLibrary(join(root, 'library'))
  await mkdir(library.directory)
  const id = crypto.randomUUID()
  const metadata = { id, name: '../outside', filename: 'SKILL.md', size: 4 }
  await writeFile(join(library.directory, `${id}.skill`), `${JSON.stringify(metadata)}\nDemo`)
  assert.equal((await library.list())[0].id, id)
  await assert.rejects(library.mountWorkspace([id], root), /Skill 名称/)
  await library.save({ id, name: 'fixed' })
  await library.mountWorkspace([id], root)
  assert.deepEqual(await readdir(join(root, 'skills')), ['fixed'])
})

test('uploaded skill ZIP mounts with its SKILL.md name and resources into isolated DSH workspace skills', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-skill-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new SkillLibrary(join(root, 'library'))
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
  const skillRoot = join(workspace, 'skills', saved.name)
  assert.equal(await readFile(join(skillRoot, 'SKILL.md'), 'utf8'), '---\nname: sample-skill\ndescription: sample description\n---\n\nInstructions')
  assert.equal(await readFile(join(skillRoot, 'references', 'help.md'), 'utf8'), 'reference content')
  await assert.rejects(readFile(join(workspace, 'escape.txt')))
  await library.mountWorkspace([], workspace)
  assert.deepEqual(await readdir(join(workspace, 'skills')), [])
})


test('archive lookup prefers root and rejects deeper or ambiguous layouts', async t => {
  const root = await mkdtemp(join(tmpdir(), 'circle-archive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new SkillLibrary(join(root, 'library'))
  const upload = (paths: string[]) => library.save({
    name: 'example', filename: 'upload.zip',
    content: Buffer.from(zipSync(Object.fromEntries(paths.map(path => [path, strToU8(path)])))).toString('base64'),
  })
  await assert.rejects(upload(['a/b/SKILL.md']), /根目录/)
  await assert.rejects(upload(['a/skill.md', 'b/help.txt']), /根目录/)
  await assert.rejects(upload(['a/skill.md', 'readme.txt']), /根目录/)
  const saved = await upload(['a/skill.md', 'skill.md'])
  await mkdir(join(root, 'skills', 'manual'), { recursive: true })
  await library.mountWorkspace([saved.id], root)
  assert.match(await readFile(join(root, 'skills/example/SKILL.md'), 'utf8'), /\nskill.md$/)
  await assert.rejects(upload(['skill.md']), /已存在/)
  await library.save({ id: saved.id, name: 'renamed' })
  await Promise.all([library.mountWorkspace([saved.id], root), library.mountWorkspace([saved.id], root)])
  assert.deepEqual((await readdir(join(root, 'skills'))).sort(), ['manual', 'renamed'])
  assert.match(await readFile(join(root, 'skills/renamed/SKILL.md'), 'utf8'), /name: renamed/)
  await library.mountWorkspace([], root)
  assert.deepEqual(await readdir(join(root, 'skills')), ['manual'])
})
