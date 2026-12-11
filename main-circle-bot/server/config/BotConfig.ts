import { dataDirectory } from './paths.js'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import type { Credentials } from '../qqbot-sdk/model/Credentials.js'
import type { CurrentUser } from '../qqbot-sdk/model/CurrentUser.js'

export interface SavedBot extends Credentials {
  account: CurrentUser
}

interface BotConfiguration {
  activeAppId: string | null
  bots: SavedBot[]
}

export class BotConfig {
  #configuration: BotConfiguration = { activeAppId: null, bots: [] }
  hasConfiguration = false
  readonly directory = resolve(dataDirectory, 'config')
  readonly file = resolve(this.directory, 'qq-bots.json')

  async load() {
    let content: string
    try {
      content = await readFile(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw new Error('无法读取 config/qq-bots.json')
    }
    const value: unknown = JSON.parse(content)
    if (!value || typeof value !== 'object' || !('bots' in value) || !Array.isArray(value.bots) ||
      !('activeAppId' in value) || (value.activeAppId !== null && typeof value.activeAppId !== 'string')) {
      throw new Error('config/qq-bots.json 格式错误')
    }
    const ids = new Set<string>()
    for (const bot of value.bots) {
      if (!bot || typeof bot.appId !== 'string' || !/^\d+$/.test(bot.appId) || ids.has(bot.appId) ||
        typeof bot.clientSecret !== 'string' || !bot.clientSecret ||
        typeof bot.account?.id !== 'string' || typeof bot.account?.username !== 'string') {
        throw new Error('config/qq-bots.json 账号格式错误')
      }
      ids.add(bot.appId)
    }
    if (value.activeAppId !== null && !ids.has(value.activeAppId)) throw new Error('当前机器人配置缺失')
    const configuration = value as BotConfiguration
    const active = configuration.bots.find(bot => bot.appId === configuration.activeAppId)
    this.#configuration = { activeAppId: active?.appId ?? null, bots: active ? [active] : [] }
    this.hasConfiguration = true
    if (configuration.bots.length > 1 || configuration.bots.length !== this.#configuration.bots.length) {
      await this.write(this.#configuration)
    }
  }

  get active(): SavedBot | undefined {
    return this.#configuration.bots[0]
  }

  list() {
    return this.#configuration.bots.map(({ appId, account }) => ({
      appId,
      username: account.username,
      userId: account.id,
      active: this.#configuration.activeAppId === appId,
    }))
  }

  async save(bot: SavedBot) {
    await this.write({ activeAppId: bot.appId, bots: [bot] })
  }

  async clear() {
    await this.write({ activeAppId: null, bots: [] })
  }

  private async write(configuration: BotConfiguration) {
    await mkdir(this.directory, { recursive: true })
    const temporary = resolve(this.directory, `.qq-bots-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify(configuration, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.file)
      this.#configuration = configuration
      this.hasConfiguration = true
    } finally {
      await rm(temporary, { force: true })
    }
  }
}
