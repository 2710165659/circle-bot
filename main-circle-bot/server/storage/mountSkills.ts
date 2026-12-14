import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { parseSkill, SkillFormatError, skillName } from './skillArchive.js'
import type { SkillLibrary } from './SkillLibrary.js'

const marker = '.circle-skill'

async function mountedVersion(path: string) {
  try { return await readFile(join(path, marker), 'utf8') }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function mountSkills(library: SkillLibrary, ids: string[], workspacePath: string) {
  const workspace = await realpath(workspacePath)
  const root = join(workspace, 'skills')
  await mkdir(root, { recursive: true })
  if (await realpath(root) !== root) throw new Error('工作区 skills 目录不能是符号链接。')
  const managed = new Map<string, string>()
  const existing = await readdir(root, { withFileTypes: true })
  for (const entry of existing) {
    if (!entry.isDirectory()) continue
    const version = await mountedVersion(join(root, entry.name))
    if (version) managed.set(entry.name, version)
  }
  const selected = await Promise.all([...new Set(ids)].map(id => library.read(id)))
  const names = new Set(selected.map(({ skill }) => skillName(skill.name)))
  if (names.size !== selected.length) throw new SkillFormatError('同一工作区不能挂载同名 Skill。')
  const catalog = selected.map(({ skill }) => ({ name: skill.name, description: skill.description, path: `skills/${skill.name}/SKILL.md` }))
  const updates = selected.map(({ skill, content }) => ({
    skill, content, version: `${skill.id}:${createHash('sha256').update(content).digest('hex')}`,
  })).filter(({ skill, version }) => managed.get(skill.name) !== version)
  const changes = new Set(updates.map(({ skill }) => skill.name))
  const removals = [...managed.keys()].filter(name => !names.has(name) || changes.has(name))
  if (!updates.length && !removals.length) return catalog
  const stage = await mkdtemp(join(workspace, '.circle-mount-'))
  const moved: string[] = []
  const installed: string[] = []
  try {
    for (const { skill, content, version } of updates) {
      const { name, filename } = skill
      if (!managed.has(name) && existing.some(entry => entry.name.toLowerCase() === name)) throw new SkillFormatError(`工作区中已有同名目录「${name}」。`)
      const { files } = parseSkill(content, filename, name, name)
      const target = join(stage, '.next', name)
      for (const [child, bytes] of files) {
        const path = resolve(target, child)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bytes, { flag: 'wx' })
      }
      await writeFile(join(target, marker), version, { flag: 'wx' })
    }
    for (const name of removals) {
      await rename(join(root, name), join(stage, name))
      moved.push(name)
    }
    for (const name of changes) {
      await rename(join(stage, '.next', name), join(root, name))
      installed.push(name)
    }
  } catch (error) {
    for (const name of installed) await rename(join(root, name), join(stage, '.next', name))
    for (const name of moved) await rename(join(stage, name), join(root, name))
    throw error
  } finally { await rm(stage, { recursive: true, force: true }) }
  return catalog
}
