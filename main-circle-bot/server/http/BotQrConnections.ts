import { randomUUID } from 'node:crypto'
import { startQrConnect } from '@tencent-connect/qqbot-connector'
import type { Credentials } from '../qqbot-sdk/model/Credentials.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { header, json, rawBody } from './http.js'
import type { ManagementServices } from './management.js'

const scanRequest = z.union([
  z.strictObject({ action: z.literal('start') }),
  z.strictObject({ action: z.enum(['status', 'save', 'cancel']), id: z.uuid() }),
])

class BotQrConnection {
  readonly id = randomUUID()
  private url?: string
  private credentials?: Credentials
  private failed = false
  private readonly stop: () => void
  private readonly timeout: NodeJS.Timeout

  constructor(onExpire: () => void, connect: typeof startQrConnect) {
    this.stop = connect({
      onQrDisplayed: url => { this.url = url },
      onQrExpired: () => { this.url = undefined },
      onFailure: () => { this.failed = true },
      onSuccess: ([bot]) => {
        if (!bot) this.failed = true
        else this.credentials = { appId: bot.appId, clientSecret: bot.appSecret }
      },
    }, { displayQrCodeToConsole: false })
    this.timeout = setTimeout(onExpire, 5 * 60_000).unref()
  }

  status() {
    if (this.failed) return { id: this.id, error: 'QQ 扫码连接失败，请重新获取二维码。' }
    if (this.credentials) return { id: this.id, appId: this.credentials.appId }
    return { id: this.id, url: this.url }
  }

  close() {
    clearTimeout(this.timeout)
    this.stop()
    const credentials = this.credentials
    this.credentials = undefined
    return credentials
  }
}

export class BotQrConnections {
  private readonly scans = new Map<string, BotQrConnection>()

  constructor(private readonly connect = startQrConnect) {}

  close(key: string) {
    const scan = this.scans.get(key)
    this.scans.delete(key)
    return scan?.close()
  }

  clear() {
    for (const key of this.scans.keys()) this.close(key)
  }

  async handle(request: IncomingMessage, response: ServerResponse, key: string,
    bot: Pick<ManagementServices['bot'], 'appId' | 'configure'>, serialize: (action: () => Promise<void>) => Promise<void>) {
    if (!header(request, 'content-type')?.startsWith('application/json')) return json(response, 403, { error: '请通过管理页扫码。' })
    let body
    try { body = scanRequest.parse(JSON.parse((await rawBody(request, 1024)).toString('utf8'))) }
    catch { return json(response, 400, { error: '扫码请求格式错误。' }) }
    if (body.action === 'start') {
      if (bot.appId()) return json(response, 409, { error: '请先退出当前机器人。' })
      this.close(key)
      const scan = new BotQrConnection(() => this.close(key), this.connect)
      this.scans.set(key, scan)
      return json(response, 200, scan.status())
    }
    const scan = this.scans.get(key)
    if (!scan || scan.id !== body.id) return json(response, 410, { error: '扫码已过期，请重新获取二维码。' })
    if (body.action === 'status') return json(response, 200, scan.status())
    if (body.action === 'cancel') {
      this.close(key)
      return json(response, 200, { cancelled: true })
    }
    return serialize(async () => {
      if (this.scans.get(key) !== scan) return json(response, 410, { error: '扫码已取消。' })
      const credentials = this.close(key)
      if (!credentials) return json(response, 409, { error: '请先用手机 QQ 扫码授权。' })
      return bot.configure(credentials, response)
    })
  }
}
