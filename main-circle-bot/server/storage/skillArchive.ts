import { unzipSync } from 'fflate'
import { parse, stringify } from 'yaml'

export const maxSkillBytes = 10 * 1024 * 1024
export class SkillFormatError extends Error {}

export function isSkillName(name: string) {
  return name.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(name)
}

export function skillName(value: string) {
  const name = value.trim()
  if (!isSkillName(name)) {
    throw new SkillFormatError('请使用小写字母、数字和单个连字符组成有效的 DSH Skill 名称。')
  }
  return name
}

function unpack(content: Buffer) {
  let total = 0
  const archive = unzipSync(content, { filter: entry => {
    if (entry.name.split(/[\\/]/).some(part => part === '..' || part === '.' || /[:\x00-\x1f]/.test(part))) return false
    if (/^[\\/]/.test(entry.name)) return false
    total += entry.originalSize
    if (entry.originalSize > maxSkillBytes || total > 50 * 1024 * 1024) throw new SkillFormatError('解压后单个文件上限为 10 MB，总大小上限为 50 MB。')
    return true
  } })
  const paths = Object.keys(archive).map(path => path.replaceAll('\\', '/'))
  const roots = new Set(paths.map(path => path.split('/')[0]))
  const root = paths.find(path => /^skill\.md$/i.test(path))
  const entry = root ?? (roots.size === 1 && paths.find(path => /^[^/]+\/skill\.md$/i.test(path)))
  if (!entry) throw new SkillFormatError('请将 SKILL.md 放在压缩包根目录，或唯一顶层文件夹的直属目录中。')
  const prefix = entry.slice(0, entry.lastIndexOf('/') + 1)
  const files = new Map<string, Uint8Array>()
  for (const [raw, bytes] of Object.entries(archive)) {
    const path = raw.replaceAll('\\', '/')
    if (!path.startsWith(prefix) || path.endsWith('/')) continue
    const child = path.slice(prefix.length)
    if (child.split('/').some(part => !part || /[. ]$/.test(part))) throw new SkillFormatError('压缩包内含无效路径。')
    files.set(/^skill\.md$/i.test(child) ? 'SKILL.md' : child, bytes)
  }
  return files
}

export function parseSkill(content: Buffer, filename: string, fallback: string, rename?: string) {
  const archive = /\.zip$/i.test(filename) || (/\.skill$/i.test(filename) && content[0] === 80 && content[1] === 75)
  const files = archive ? unpack(content) : new Map([['SKILL.md', content]])
  const text = Buffer.from(files.get('SKILL.md')!).toString('utf8').replace(/^\uFEFF/, '')
  if (!text.trim()) throw new SkillFormatError('SKILL.md 内容为空。')
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  const metadata = header ? parse(header[1]) : {}
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new SkillFormatError('SKILL.md 顶部的 YAML 格式有误。')
  const defaultName = fallback === filename ? filename.replace(/\.(md|skill|zip)$/i, '') : fallback
  const name = skillName(rename ?? (typeof metadata.name === 'string' ? metadata.name : defaultName))
  const description = typeof metadata.description === 'string' && metadata.description.trim() || '未提供描述'
  if (metadata.name !== name || metadata.description !== description || !header) {
    const yaml = stringify({ ...metadata, name, description })
    files.set('SKILL.md', Buffer.from(`---\n${yaml}---\n${text.slice(header?.[0].length ?? 0)}`))
  }
  return { name, description, files }
}
