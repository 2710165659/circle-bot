import { randomBytes } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { providerDirectory } from '../../config/paths.js'
import type { MCPEntry } from '../qqbot-mcp-bridge/MCPConfig.js'

let token: string | undefined

export function dshToken() {
  if (token) return token
  const file = join(providerDirectory, 'dsh-token')
  try {
    token = readFileSync(file, 'utf8').trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    mkdirSync(providerDirectory, { recursive: true })
    const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`
    writeFileSync(temporary, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
    try { linkSync(temporary, file) }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause }
    finally { unlinkSync(temporary) }
    token = readFileSync(file, 'utf8').trim()
  }
  if (!token) throw new Error('DSH 内部令牌文件为空。')
  return token
}

export function dshConnection(entries: MCPEntry[], entry?: MCPEntry) {
  const known = entry ?? entries.find(item => item.id === 'dsh' || (item.enabled && item.catalog?.some(tool => tool.name === 'dsh_send')))
  if (!known || known.transport === 'builtin') {
    const base = new URL(`http://127.0.0.1:${process.env.DSH_PORT ?? 47999}`)
    return { base, headers: { Authorization: `Bearer ${dshToken()}` } }
  }
  if (!known.url) return undefined
  const base = new URL(known.url)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid DSH URL.')
  return { base, headers: known.headers ?? {} }
}
