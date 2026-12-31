import { basename } from 'node:path'
import { QQOperations } from '../../qqbot-sdk/QQOperations.js'
import { QQApiError } from '../../qqbot-sdk/QQApi.js'
import { downloadImage } from '../../qqbot-sdk/downloadImage.js'
import type { SendMessageResponse } from '../../qqbot-sdk/model/SendMessageResponse.js'
import type { LiveMessage } from '../../../shared/LiveMessage.js'
import { ConversationPermission } from './ConversationPermission.js'
import { MessageStore } from './MessageStore.js'
import { messageAttachments } from '../../storage/historyMessage.js'
import { searchImageHost, searchImageLink, searchImageSource } from '../ds-api-mcp/searchImages.js'
import { qqTools, sendSchema, historySchema, historyImageSchema, historyImageToolName, attachmentSchema, scheduleSchema, scheduleUpdateSchema, scheduleListSchema, scheduleCancelSchema } from './tools.js'
import type { WorkspaceIntegration } from '../workspace/WorkspaceIntegration.js'

import type { ScheduledMessages } from './ScheduledMessages.js'
import type { ScheduledContent } from './tools.js'

export class QQBridge {
  readonly sent: { ref: string; text: string; timestamp: string }[] = []

  constructor(
    readonly permission: ConversationPermission,
    readonly store: MessageStore,
    private readonly account: { id: string; name: string; avatar?: string },
    private readonly onSent: (message: LiveMessage) => void,
    private readonly schedules?: ScheduledMessages,
    private readonly proactive = false,
    private readonly workspace?: WorkspaceIntegration,
  ) {}

  async call(name: string, args: unknown, signal = this.permission.signal) {
    this.permission.check()
    try {
      if (name === 'qq_send') return await this.send(sendSchema.parse(args))
      if (name === 'qq_history') return this.store.query(this.permission.scope, historySchema.parse(args), this.account.id)
      if (name === historyImageToolName) return await this.viewHistoryImage(historyImageSchema.parse(args), signal)
      if (name === 'qq_send_image' || name === 'qq_send_file') {
        const attachment = attachmentSchema.parse(args)
        const isImage = name === 'qq_send_image'
        const imageUrl = isImage ? searchImageSource(this.store, this.permission.scope, attachment.source) : undefined
        const source = imageUrl ?? await this.workspaceSource(attachment.source, signal)
        return await this.sendAttachment({ ...attachment, source }, isImage ? 1 : 4)
      }
      const { scope } = this.permission
      if (this.schedules && name === 'qq_schedule_send') return this.schedules.create(scope, scheduleSchema.parse(args))
      if (this.schedules && name === 'qq_schedule_update') return this.schedules.update(scope, scheduleUpdateSchema.parse(args))
      if (this.schedules && name === 'qq_schedule_list') return this.schedules.list(scope, scheduleListSchema.parse(args))
      if (this.schedules && name === 'qq_schedule_cancel') return this.schedules.cancel(scope, scheduleCancelSchema.parse(args).ref)
      throw new Error('Unknown tool.')
    } catch (error) {
      if (error instanceof QQApiError) throw new Error(`QQ ${error.operation} failed (${error.code ?? error.status}).`, { cause: error })
      if (error instanceof Error && error.name === 'ZodError') throw new Error('Invalid tool arguments.')
      if (error instanceof Error && 'code' in error) throw new Error(`File operation failed (${String(error.code)}).`, { cause: error })
      throw error
    }
  }

  definitions() {
    return qqTools
  }

  async prepareDeepSeekOcr(args: Record<string, unknown>, signal: AbortSignal) {
    const source = args.file
    const { scope, api } = this.permission
    if (scope.kind !== 'group' || typeof source !== 'string') return args
    const attachment = this.store.groupAttachment(scope, source)
    if (!attachment) return args
    const url = new URL(source)
    const hosts = new Set(['multimedia.nt.qq.com.cn', 'multimedia.nt.qq.com', 'api.sgroup.qq.com', 'api.bot.qq.com'])
    const qqFileHost = url.hostname === 'ftn.qq.com' || url.hostname.endsWith('.ftn.qq.com')
    if (url.protocol !== 'https:' || url.port || url.username || url.password || (!hosts.has(url.hostname) && !qqFileHost)) return args
    const file = await api.downloadGroupFile(source, AbortSignal.any([signal, this.permission.signal]))
    this.permission.check('group')
    if (!file) throw new Error('Unsupported QQ group file URL.')
    const contentType = file.contentType.split(';', 1)[0].trim().toLowerCase()
    const declaredType = attachment.content_type?.split(';', 1)[0].trim().toLowerCase()
    const filename = attachment.filename ?? url.searchParams.get('name') ?? url.pathname
    const mimeType = mimeFromName(filename) ?? mimeFromName(url.pathname)
      ?? [contentType, declaredType].find(type => !!type && type !== 'application/octet-stream' && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(type))
    if (!mimeType) throw new Error('Unknown QQ group file type.')
    return { ...args, file: `data:${mimeType};name=${encodeURIComponent(filename.split(/[?#]/, 1)[0].split('/').pop() || 'attachment')};base64,${file.data.toString('base64')}` }
  }

  async viewHistoryImage({ ref, index = 1, quoted }: { ref: string; index?: number; quoted?: boolean }, signal: AbortSignal) {
    const { scope } = this.permission
    const message = this.store.find(scope, ref)
    if (message.recalled) throw new Error('Message recalled.')
    const quote = quoted ? this.store.quote(scope, message) : undefined
    const files = quoted ? quote?.attachments : messageAttachments(message)
    const image = files?.filter(file => file.image)[index - 1]
    if (!image) throw new Error('Image not found in this message.')
    if (!image.url) throw new Error('No download URL for this image.')
    const direction = quoted ? quote?.direction : message.direction
    const host = direction === 'sent' && searchImageLink(image.url) ? searchImageHost : undefined
    const content = await downloadImage(image.url, AbortSignal.any([signal, this.permission.signal]), host)
    this.permission.check()
    if (!content) throw new Error('Could not read image. It may have expired, exceeded the size limit or come from an unsupported source.')
    return content
  }

  async send({ text, reference }: { text: string; reference?: string }) {
    this.permission.check()
    if (!text.trim()) throw new Error('Provide a message body.')
    const { scope, api, signal } = this.permission
    const quote = reference ? this.reference(reference) : undefined
    const reply = this.reply()
    const body = { msg_type: 2, markdown: { content: text }, ...reply, message_reference: quote }
    const sent = await api.request<SendMessageResponse>(`${QQOperations.path(scope.kind, scope.target)}/messages`, body, 'POST', signal)
    return { ok: true, ref: this.remember(sent, text, [], body) }
  }

  async sendScheduled(content: ScheduledContent) {
    this.permission.check()
    if (content.type === 'text') return this.send(content)
    const source = await this.workspaceSource(content.source, this.permission.signal)
    return this.sendAttachment({ ...content, source }, content.type === 'image' ? 1 : 4)
  }

  private async sendAttachment({ source, reference }: { source: string; reference?: string }, type: 1 | 4) {
    const { scope, api, signal } = this.permission
    const quote = reference ? this.reference(reference) : undefined
    const remote = /^https?:\/\//i.test(source)
    const inline = /^data:[^,]*;name=([^;,]+);base64,([A-Za-z0-9+/=]*)$/.exec(source)
    const fileName = inline ? decodeURIComponent(inline[1]) : remote ? basename(new URL(source).pathname) : basename(source)
    const media = remote
      ? await QQOperations.upload(api, scope.kind, scope.target, { file_type: type, url: source, srv_send_msg: false }, signal)
      : inline ? await QQOperations.upload(api, scope.kind, scope.target, { file_type: type, file_name: fileName, file_data: inline[2], srv_send_msg: false }, signal)
      : await QQOperations.uploadLocal(api, scope.kind, scope.target, source, type, undefined, signal)
    this.permission.check()
    const body = { msg_type: 7, media: { file_info: media.file_info }, ...this.reply(), message_reference: quote }
    const sent = await api.request<SendMessageResponse>(`${QQOperations.path(scope.kind, scope.target)}/messages`, body, 'POST', signal)
    const label = type === 1 ? 'Image' : 'File'
    const images = type === 1 && remote ? [{ url: source, label: fileName || label }] : []
    return { ok: true, ref: this.remember(sent, `[${label}] ${fileName}`, images, {
      attachments: [{ filename: fileName, content_type: type === 1 ? 'image' : 'file', url: remote ? source : undefined }],
      message_reference: quote,
    }) }
  }

  private async workspaceSource(source: string, signal: AbortSignal) {
    if (/^(?:https?:\/\/|data:)/i.test(source)) return source
    if (!this.workspace) return source
    return await this.workspace.resolveFile(this.permission.scope, source, signal)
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
      avatar: this.account.avatar, text, timestamp: sent.timestamp ?? '', images,
    }
    const saved = this.store.save(this.permission.scope, message, 'sent', { ...raw, ext_info: sent.ext_info })
    this.sent.push({ ref: saved.ref, text, timestamp: saved.timestamp })
    this.onSent({ ...message, timestamp: saved.timestamp })
    return saved.ref
  }

  private reference(ref: string) {
    const message = this.store.find(this.permission.scope, ref)
    const ext = message.raw.ext_info as { ref_idx?: string } | undefined
    const scene = message.raw.message_scene as { ext?: (string | { msg_idx?: string })[] } | undefined
    const entry = scene?.ext?.find(value => typeof value === 'string' ? value.startsWith('msg_idx=') : !!value?.msg_idx)
    const id = ext?.ref_idx ?? (typeof entry === 'string' ? entry.slice('msg_idx='.length) : entry?.msg_idx)
    if (!id) throw new Error('No quote index available for this message.')
    return { message_id: id }
  }

}

function mimeFromName(name: string) {
  const extension = name.split(/[?#]/, 1)[0].split('.').pop()?.toLowerCase()
  return ({
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  } as Record<string, string>)[extension ?? '']
}
