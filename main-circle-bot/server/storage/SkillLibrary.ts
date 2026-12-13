import { unzipSync } from 'fflate'
import { parse } from 'yaml'
import { dataDirectory } from '../config/paths.js'
import { mkdir, open, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { relative, resolve, sep, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { writeConfig } from '../custom-agent/writeConfig.js'

export const maxSkillBytes = 10 * 1024 * 1024
const maxHeaderBytes = 4096
const idSchema = z.uuid()
const nameSchema = z.string().trim().min(1).max(100)
const filenameSchema = z.string().min(1).max(255).refine(value => !/[\\/\p{Cc}]/u.test(value))
const uploadSchema = z.strictObject({ id: idSchema.optional(), name: nameSchema, filename: filenameSchema.optional(), content: z.base64().optional() })
const metadataSchema = z.object({ id: idSchema, name: nameSchema, filename: filenameSchema, size: z.number(), description: z.string().optional() })
type Skill = z.infer<typeof metadataSchema>

export class SkillLibrary {
  readonly directory: string
  readonly dshDirectory: string

  constructor(directory = resolve(dataDirectory, 'skill-uploads'), dshDirectory = resolve(process.env.DSH_HOME ?? resolve(dataDirectory, 'dsh-home'), 'circle-bot', 'skills')) {
    this.directory = directory
    this.dshDirectory = dshDirectory
  }

  private path(id: string) { return resolve(this.directory, `${idSchema.parse(id)}.skill`) }

  private async mount(root: string, filename: string, content: Buffer, metadata: Skill) {
    await mkdir(root, { recursive: true })
    if (/\.(?:zip|skill)$/i.test(filename) && content[0] === 0x50 && content[1] === 0x4b) {
      const files = unzipSync(content)
      const skillFile = Object.keys(files).find(name => /(?:^|\/)SKILL\.md$/i.test(name) && files[name].length <= 1024 * 1024)
      if (!skillFile) throw new Error('压缩包中未找到有效的 SKILL.md。')
      const prefix = skillFile.slice(0, skillFile.lastIndexOf('/') + 1)
      for (const [name, bytes] of Object.entries(files)) {
        if (!name.startsWith(prefix) || name.endsWith('/')) continue
        const child = name.slice(prefix.length)
        if (!child || isAbsolute(child) || child.split(/[\\/]/).some(part => !part || part === '.' || part === '..' || part.includes(':'))) continue
        const destination = resolve(root, child)
        const path = relative(root, destination)
        if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) continue
        if (bytes.length > maxSkillBytes) throw new Error('Skill 内单个资源不能超过 10 MB。')
        await mkdir(resolve(destination, '..'), { recursive: true })
        await writeFile(destination, bytes)
      }
      return
    }
    const text = content.toString('utf8')
    const dshContent = text.startsWith('---') ? content : Buffer.from(`---\nname: ${JSON.stringify(metadata.name)}\ndescription: ${JSON.stringify(metadata.description)}\n---\n\n${text}`)
    await writeFile(resolve(root, 'SKILL.md'), dshContent)
  }

  async mountWorkspace(ids: string[], workspacePath: string) {
    const workspace = await realpath(workspacePath)
    const root = resolve(workspace, 'skills')
    const selected = new Set([...new Set(ids)].map(id => idSchema.parse(id)))
    await mkdir(root, { recursive: true })
    if (await realpath(root) !== root) throw new Error('工作区 skills 目录不能是符号链接。')
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (idSchema.safeParse(entry.name).success && !selected.has(entry.name)) await rm(resolve(root, entry.name), { recursive: true, force: true })
    }
    for (const id of selected) {
      const { skill, content } = await this.read(id)
      const target = resolve(root, id)
      await rm(target, { recursive: true, force: true })
      await this.mount(target, skill.filename, content, skill)
    }
  }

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
        const metadata = this.metadata(buffer.subarray(0, bytesRead))
        const content = (await readFile(this.path(id))).subarray(metadata.offset)
        const info = skillInfo(content, metadata.skill.filename)
        skills.push({ ...metadata.skill, name: info.name ?? metadata.skill.name, description: info.description })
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
    const info = skillInfo(content, filename)
    const skill: Skill = { id: input.id ?? randomUUID(), name: info.name ?? input.name, filename, size: content.length, description: info.description }
    await writeConfig(this.path(skill.id), Buffer.concat([Buffer.from(`${JSON.stringify(skill)}\n`), content]))
    await rm(resolve(this.dshDirectory, `${skill.id}.md`), { force: true })
    await rm(resolve(this.dshDirectory, skill.id), { recursive: true, force: true })
    return skill
  }

  async remove(id: string) {
    await rm(this.path(id))
    await rm(resolve(this.dshDirectory, `${id}.md`), { force: true })
    await rm(resolve(this.dshDirectory, id), { recursive: true, force: true })
  }
}

function skillInfo(content: Buffer, filename: string) {
  let text = content.toString('utf8')
  if (/\.(?:zip|skill)$/i.test(filename) && content[0] === 0x50 && content[1] === 0x4b) {
    const files = unzipSync(content)
    const key = Object.keys(files).find(name => /(?:^|\/)SKILL\.md$/i.test(name) && files[name].length <= 1024 * 1024)
    const entry = key ? files[key] : undefined
    if (!entry) return { name: undefined, description: '未提供描述' }
    text = Buffer.from(entry).toString('utf8')
  }
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (!header) return { name: undefined, description: '未提供描述' }
  try {
    const metadata = parse(header[1])
    return {
      name: typeof metadata?.name === 'string' && nameSchema.safeParse(metadata.name).success ? metadata.name.trim() : undefined,
      description: typeof metadata?.description === 'string' ? metadata.description.trim() : '未提供描述',
    }
  } catch { return { name: undefined, description: '未提供描述' } }
}
