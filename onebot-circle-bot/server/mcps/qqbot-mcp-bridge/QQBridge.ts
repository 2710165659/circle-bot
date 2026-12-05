import { basename } from 'node:path'
import { QQOperations } from '../../qqbot-sdk/QQOperations.js'
import { QQApiError } from '../../qqbot-sdk/QQApi.js'
import { downloadImage } from '../../qqbot-sdk/downloadImage.js'
import type { SendMessageResponse } from '../../qqbot-sdk/model/SendMessageResponse.js'
import type { LiveMessage } from '../../../shared/LiveMessage.js'
import { ConversationPermission } from './ConversationPermission.js'
import { MessageStore } from './MessageStore.js'
import { messageAttachments } from '../../storage/historyMessage.js'
import { qqTools, sendSchema, historySchema, historyImageSchema, historyImageToolName, attachmentSchema, scheduleSchema, scheduleListSchema, scheduleCancelSchema } from './tools.js'

import type { ScheduledMessages } from './ScheduledMessages.js'
import type { ScheduledContent } from './tools.js'

export class QQBridge {
  readonly sent: { ref: string; text: string }[] = []

  constructor(
    readonly permission: ConversationPermission,
    readonly store: MessageStore,
    private readonly account: { id: string; name: string; avatar?: string },
    private readonly onSent: (message: LiveMessage) => void,
    private readonly schedules?: ScheduledMessages,
    private readonly proactive = false,
  ) {}

  async call(name: string, args: unknown, signal = this.permission.signal) {
    this.permission.check()
    try {
      if (name === 'qq_send') return await this.send(sendSchema.parse(args))
      if (name === 'qq_history') return this.store.query(this.permission.scope, historySchema.parse(args), this.account.id)
      if (name === historyImageToolName) return await this.viewHistoryImage(historyImageSchema.parse(args), signal)
      if (name === 'qq_send_image' || name === 'qq_send_file') {
        return await this.sendAttachment(attachmentSchema.parse(args), name === 'qq_send_image' ? 1 : 4)
      }
      const { scope } = this.permission
      if (this.schedules && name === 'qq_schedule_send') return this.schedules.create(scope, scheduleSchema.parse(args))
      if (this.schedules && name === 'qq_schedule_list') return this.schedules.list(scope, scheduleListSchema.parse(args))
      if (this.schedules && name === 'qq_schedule_cancel') return this.schedules.cancel(scope, scheduleCancelSchema.parse(args).ref)
      throw new Error('工具不存在。')
    } catch (error) {
      if (error instanceof QQApiError) throw new Error(`QQ 操作失败（${error.code ?? error.status}）。`)
      if (error instanceof Error && error.name === 'ZodError') throw new Error('工具参数格式错误。')
      if (error instanceof Error && 'code' in error) throw new Error(`文件操作失败（${String(error.code)}）。`)
      throw error
    }
  }

  definitions() {
    return qqTools
  }

  private async viewHistoryImage({ ref, index = 1, quoted }: { ref: string; index?: number; quoted?: boolean }, signal: AbortSignal) {
    const { scope } = this.permission
    const message = this.store.find(scope, ref)
    if (message.recalled) throw new Error('消息已撤回。')
    const files = quoted ? this.store.quote(scope, message)?.attachments : messageAttachments(message)
    const image = files?.filter(file => file.image)[index - 1]
    if (!image) throw new Error('该消息中没有指定的图片。')
    if (!image.url) throw new Error('该图片没有可用的下载地址。')
    const content = await downloadImage(image.url, AbortSignal.any([signal, this.permission.signal]))
    this.permission.check()
    if (!content) throw new Error('无法读取历史图片。图片可能已过期、超出大小限制或来源不受支持。')
    return content
  }

  async send({ text, reference }: { text: string; reference?: string }) {
    this.permission.check()
    if (!text.trim()) throw new Error('请提供消息正文。')
    const { scope, api, signal } = this.permission
    const quote = reference ? this.reference(reference) : undefined
    const reply = this.reply()
    const body = { msg_type: 2, markdown: { content: text }, ...reply, message_reference: quote }
    const sent = await api.request<SendMessageResponse>(`${QQOperations.path(scope.kind, scope.target)}/messages`, body, 'POST', signal)
    return { ok: true, ref: this.remember(sent, text, [], body) }
  }

  sendScheduled(content: ScheduledContent) {
    this.permission.check()
    return content.type === 'text' ? this.send(content) : this.sendAttachment(content, content.type === 'image' ? 1 : 4)
  }

  private async sendAttachment({ source, reference }: { source: string; reference?: string }, type: 1 | 4) {
    const { scope, api, signal } = this.permission
    const quote = reference ? this.reference(reference) : undefined
    const remote = /^https?:\/\//i.test(source)
    const fileName = remote ? basename(new URL(source).pathname) : basename(source)
    const media = remote
      ? await QQOperations.upload(api, scope.kind, scope.target, { file_type: type, url: source, srv_send_msg: false }, signal)
      : await QQOperations.uploadLocal(api, scope.kind, scope.target, source, type, undefined, signal)
    this.permission.check()
    const body = { msg_type: 7, media: { file_info: media.file_info }, ...this.reply(), message_reference: quote }
    const sent = await api.request<SendMessageResponse>(`${QQOperations.path(scope.kind, scope.target)}/messages`, body, 'POST', signal)
    const label = type === 1 ? '图片' : '文件'
    const images = type === 1 && remote ? [{ url: source, label: fileName || label }] : []
    return { ok: true, ref: this.remember(sent, `[${label}] ${fileName}`, images, {
      attachments: [{ filename: fileName, content_type: type === 1 ? 'image' : 'file', url: remote ? source : undefined }],
      message_reference: quote,
    }) }
  }

  private reply() {
    const { scope, messageId } = this.permission
    if (this.proactive) return {}
    return { msg_id: messageId, msg_seq: this.store.nextSequence(scope.appId, messageId) }
  }

  private remember(sent: SendMessageResponse, text: string, images: LiveMessage['images'], raw: object) {
    this.permission.check()
    const message: LiveMessage = {
      id: sent.id, conversation: this.permission.scope.target, sender: this.account.id, nickname: this.account.name,
      avatar: this.account.avatar, text, timestamp: sent.timestamp || new Date().toISOString(), images,
    }
    const saved = this.store.save(this.permission.scope, message, 'sent', { ...raw, ext_info: sent.ext_info })
    this.sent.push({ ref: saved.ref, text })
    this.onSent(message)
    return saved.ref
  }

  private reference(ref: string) {
    const message = this.store.find(this.permission.scope, ref)
    const ext = message.raw.ext_info as { ref_idx?: string } | undefined
    const scene = message.raw.message_scene as { ext?: (string | { msg_idx?: string })[] } | undefined
    const entry = scene?.ext?.find(value => typeof value === 'string' ? value.startsWith('msg_idx=') : !!value?.msg_idx)
    const id = ext?.ref_idx ?? (typeof entry === 'string' ? entry.slice('msg_idx='.length) : entry?.msg_idx)
    if (!id) throw new Error('此消息暂未提供引用索引。')
    return { message_id: id }
  }

}
