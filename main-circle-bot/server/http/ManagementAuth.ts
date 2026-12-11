import { dataDirectory } from '../config/paths.js'
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const lifetime = 8 * 60 * 60 * 1000

export class ManagementAuth {
  readonly file = resolve(dataDirectory, 'config', 'management-auth.json')
  private passwordHash = ''
  private mustChange = true
  private readonly sessions = new Map<string, number>()

  async load() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8')) as { passwordHash?: unknown; mustChange?: unknown; sessions?: unknown }
      if (typeof saved.passwordHash === 'string' && /^[a-f0-9]{128}$/.test(saved.passwordHash)) {
        this.passwordHash = saved.passwordHash
        this.mustChange = saved.mustChange !== false
        if (saved.sessions && typeof saved.sessions === 'object' && !Array.isArray(saved.sessions)) {
          for (const [key, expiresAt] of Object.entries(saved.sessions)) {
            if (/^[a-f0-9]{64}$/.test(key) && typeof expiresAt === 'number' && expiresAt > Date.now()) this.sessions.set(key, expiresAt)
          }
        }
        return
      }
    } catch {}
    this.passwordHash = await this.hash('admin')
    this.mustChange = true
    await this.save()
  }

  private async hash(password: string) {
    return (await scrypt(password, 'circle-management-v1', 64) as Buffer).toString('hex')
  }

  private async save() {
    await mkdir(resolve(this.file, '..'), { recursive: true })
    const temporary = `${this.file}.${randomBytes(8).toString('hex')}.tmp`
    try {
      await writeFile(temporary, JSON.stringify({ passwordHash: this.passwordHash, mustChange: this.mustChange, sessions: Object.fromEntries(this.sessions) }), { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.file)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  }

  async login(password: unknown) {
    if (typeof password !== 'string' || !timingSafeEqual(Buffer.from(await this.hash(password)), Buffer.from(this.passwordHash))) return undefined
    const token = randomBytes(32).toString('base64url')
    this.sessions.set(createHash('sha256').update(token).digest('hex'), Date.now() + lifetime)
    await this.save()
    return { token, mustChange: this.mustChange }
  }

  authenticate(token?: string) {
    if (!token) return undefined
    const key = createHash('sha256').update(token).digest('hex')
    const expiresAt = this.sessions.get(key)
    if (!expiresAt || expiresAt <= Date.now()) { this.sessions.delete(key); return undefined }
    return { key, mustChange: this.mustChange }
  }

  async logout(key: string) {
    this.sessions.delete(key)
    await this.save()
  }

  async changePassword(current: unknown, next: unknown) {
    if (typeof current !== 'string' || !timingSafeEqual(Buffer.from(await this.hash(current)), Buffer.from(this.passwordHash))) throw new Error('当前密码不正确。')
    if (typeof next !== 'string' || next.length < 8 || next.length > 128) throw new Error('新密码长度需要为 8 到 128 个字符。')
    this.passwordHash = await this.hash(next)
    this.mustChange = false
    this.sessions.clear()
    const token = randomBytes(32).toString('base64url')
    const key = createHash('sha256').update(token).digest('hex')
    this.sessions.set(key, Date.now() + lifetime)
    await this.save()
    return token
  }
}
