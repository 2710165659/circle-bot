import { open, readFile, readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { dataDirectory } from '../config/paths.js'
import { writeConfig } from '../custom-agent/writeConfig.js'
import { isSkillName, maxSkillBytes, parseSkill, SkillFormatError } from './skillArchive.js'
import { mountSkills } from './mountSkills.js'

const maxHeaderBytes = 16384
const idSchema = z.uuid()
const nameSchema = z.string().trim().min(1).max(100)
const filenameSchema = z.string().min(1).max(255).refine(value => !/[\\/\p{Cc}]/u.test(value))
const uploadSchema = z.strictObject({ id: idSchema.optional(), name: nameSchema, filename: filenameSchema.optional(), content: z.base64().optional() })
const metadataSchema = z.object({ id: idSchema, name: nameSchema, filename: filenameSchema, size: z.number(), description: z.string().optional() })
type Skill = z.infer<typeof metadataSchema>

function resolveSkill(skill: Skill, content: Buffer) {
  if (isSkillName(skill.name)) return skill
  try {
    const { name, description } = parseSkill(content, skill.filename, skill.name)
    return { ...skill, name, description }
  } catch {
    return skill
  }
}

export class SkillLibrary {
  private readonly mounts = new Map<string, Promise<unknown>>()
  constructor(readonly directory = resolve(dataDirectory, 'skill-uploads')) {}

  private path(id: string) { return resolve(this.directory, `${idSchema.parse(id)}.skill`) }

  mountWorkspace(ids: string[], workspacePath: string) {
    const path = resolve(workspacePath)
    const previous = this.mounts.get(path) ?? Promise.resolve()
    const pending = previous.then(() => mountSkills(this, ids, path))
    const settled = pending.catch(() => {})
    this.mounts.set(path, settled)
    void settled.then(() => { if (this.mounts.get(path) === settled) this.mounts.delete(path) })
    return pending
  }

  async ids() {
    const names = await readdir(this.directory).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [] as string[]
      throw error
    })
    return names.filter(name => name.endsWith('.skill') && idSchema.safeParse(name.slice(0, -6)).success).map(name => name.slice(0, -6))
  }

  async count() { return (await this.ids()).length }

  async list() {
    const skills: Skill[] = []
    for (const id of await this.ids()) {
      const file = await open(this.path(id)).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      })
      if (!file) continue
      try {
        const buffer = Buffer.alloc(maxHeaderBytes)
        const { bytesRead } = await file.read(buffer)
        const { skill, offset } = this.metadata(buffer.subarray(0, bytesRead))
        if (isSkillName(skill.name)) {
          skills.push(skill)
          continue
        }
        const content = Buffer.concat([buffer.subarray(offset, bytesRead), await file.readFile()])
        skills.push(resolveSkill(skill, content))
      } finally { await file.close() }
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name))
  }

  private metadata(buffer: Buffer) {
    const offset = buffer.indexOf(10) + 1
    if (!offset) throw new SkillFormatError('Skill 文件格式错误。')
    return { offset, skill: metadataSchema.parse(JSON.parse(buffer.toString('utf8', 0, offset))) }
  }

  async read(id: string) {
    const buffer = await readFile(this.path(id))
    const { skill, offset } = this.metadata(buffer)
    const content = buffer.subarray(offset)
    return { skill: resolveSkill(skill, content), content }
  }

  async save(value: unknown) {
    const input = uploadSchema.parse(value)
    const previous = input.id ? await this.read(input.id) : undefined
    const content = input.content === undefined ? previous?.content : Buffer.from(input.content, 'base64')
    const filename = input.content === undefined ? previous?.skill.filename : input.filename
    if (!content || !filename || !content.length || content.length > maxSkillBytes) throw new SkillFormatError('请选择大小在 1 字节至 10 MB 之间的文件。')
    const rename = previous && input.name !== previous.skill.name || !input.content ? input.name : undefined
    const { name, description } = parseSkill(content, filename, input.name, rename)
    if ((await this.list()).some(item => item.id !== input.id && item.name === name)) throw new SkillFormatError(`Skill「${name}」已存在。`)
    const skill: Skill = { id: input.id ?? randomUUID(), name, filename, size: content.length, description }
    const header = Buffer.from(`${JSON.stringify(skill)}\n`)
    if (header.length > maxHeaderBytes) throw new SkillFormatError('Skill 描述过长。')
    await writeConfig(this.path(skill.id), Buffer.concat([header, content]))
    return skill
  }

  async remove(id: string) { await rm(this.path(id)) }
}
