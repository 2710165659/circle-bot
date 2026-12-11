import { dataDirectory } from '../config/paths.js'
import { open, readFile, readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { writeConfig } from '../custom-agent/writeConfig.js'

export const maxSkillBytes = 10 * 1024 * 1024
const maxHeaderBytes = 4096
const idSchema = z.uuid()
const nameSchema = z.string().trim().min(1).max(100)
const filenameSchema = z.string().min(1).max(255).refine(value => !/[\\/\p{Cc}]/u.test(value))
const uploadSchema = z.strictObject({ id: idSchema.optional(), name: nameSchema, filename: filenameSchema.optional(), content: z.base64().optional() })
const metadataSchema = z.object({ id: idSchema, name: nameSchema, filename: filenameSchema, size: z.number() })
type Skill = z.infer<typeof metadataSchema>

export class SkillLibrary {
  readonly directory = resolve(dataDirectory, 'skill-uploads')

  private path(id: string) { return resolve(this.directory, `${idSchema.parse(id)}.skill`) }

  async list() {
    const names = await readdir(this.directory).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [] as string[]
      throw error
    })
    const skills: Skill[] = []
    for (const name of names) {
      const id = name.slice(0, -6)
      if (!name.endsWith('.skill') || !idSchema.safeParse(id).success) continue
      const file = await open(this.path(id)).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      })
      if (!file) continue
      try {
        const buffer = Buffer.alloc(maxHeaderBytes)
        const { bytesRead } = await file.read(buffer)
        skills.push(this.metadata(buffer.subarray(0, bytesRead)).skill)
      } finally { await file.close() }
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }

  private metadata(buffer: Buffer) {
    const offset = buffer.indexOf(10) + 1
    if (!offset) throw new Error('Skill 文件格式错误。')
    return { offset, skill: metadataSchema.parse(JSON.parse(buffer.toString('utf8', 0, offset))) }
  }

  async read(id: string) {
    const buffer = await readFile(this.path(id))
    const { skill, offset } = this.metadata(buffer)
    return { skill, content: buffer.subarray(offset) }
  }

  async save(value: unknown) {
    const input = uploadSchema.parse(value)
    const previous = input.id ? await this.read(input.id) : undefined
    const content = input.content === undefined ? previous?.content : Buffer.from(input.content, 'base64')
    const filename = input.content === undefined ? previous?.skill.filename : input.filename
    if (!content || !filename || content.length === 0 || content.length > maxSkillBytes) throw new Error('请选择大小在 1 字节至 10 MB 之间的文件。')
    const skill: Skill = { id: input.id ?? randomUUID(), name: input.name, filename, size: content.length }
    await writeConfig(this.path(skill.id), Buffer.concat([Buffer.from(`${JSON.stringify(skill)}\n`), content]))
    return skill
  }

  async remove(id: string) { await rm(this.path(id)) }
}
