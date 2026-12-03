import { imageUrl } from '../../shared/imageUrl.js'
import type { HistoryAttachment, HistoryMessage, HistoryQuote } from '../../shared/LiveMessage.js'
import type { StoredMessage } from '../qqbot-mcp-bridge/MessageStore.js'

function object(value: unknown) {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}
function string(value: unknown) { return typeof value === 'string' && value.trim() ? value : undefined }
function array(value: unknown) { return Array.isArray(value) ? value.map(object) : [] }

function attachments(value: unknown) {
  return array(value).map(file => {
    const type = string(file.content_type)
    return {
      name: string(file.filename) ?? '附件文件', url: imageUrl(file.url), type,
      size: typeof file.size === 'number' && file.size > 0 ? file.size : undefined,
      image: type === 'image' || (type?.startsWith('image/') ?? false),
    }
  })
}

export function messageAttachments(message: StoredMessage) {
  const files: (HistoryAttachment & { type?: string })[] = attachments(message.raw.attachments)
  for (const image of message.images) {
    const url = imageUrl(image.url)
    if (!url) continue
    const file = files.find(file => file.url === url)
    if (file) file.image = true
    else files.push({ name: image.label, url, image: true })
  }
  return files
}

function sceneIndex(message: StoredMessage, key: 'msg_idx' | 'ref_msg_idx') {
  const ext = object(message.raw.message_scene).ext
  if (!Array.isArray(ext)) return
  for (const value of ext) {
    if (typeof value === 'string' && value.startsWith(`${key}=`)) return value.slice(key.length + 1)
    const found = string(object(value)[key])
    if (found) return found
  }
}

export function messageReferences(message: StoredMessage) {
  return [message.id, string(object(message.raw.ext_info).ref_idx), sceneIndex(message, 'msg_idx')].filter((id): id is string => !!id)
}

export function quoteReference(message: StoredMessage) {
  const explicit = string(object(message.raw.message_reference).message_id) ?? sceneIndex(message, 'ref_msg_idx')
  if (explicit) return explicit
  const own = messageReferences(message)
  return array(message.raw.msg_elements).map(element => string(element.msg_idx)).find(id => id && !own.includes(id))
}

function displayText(text: string, message: StoredMessage, nameOf: (id: string) => string | undefined) {
  const mentions = array(message.raw.mentions)
  return text.replace(/<@!?([\w-]+)>/g, (_, id: string) => {
    const mention = mentions.find(item => item.id === id || item.member_openid === id)
    return `@${id === 'all' || mention?.scope === 'all' ? '全体成员' : string(mention?.member_nickname) ?? string(mention?.username) ?? nameOf(id) ?? (mention?.is_you ? 'Circle Bot' : '未知成员')}`
  })
}

export function quotePreview(message: StoredMessage, reference: string, quoted?: StoredMessage, nameOf: (id: string) => string | undefined = () => undefined): HistoryQuote {
  const author = quoted && !['', quoted.sender, '未提供昵称'].includes(quoted.nickname) ? quoted.nickname : undefined
  if (quoted?.recalled) return { ref: quoted.ref, author, text: '消息已撤回' }
  const elements = array(message.raw.msg_elements)
  const element = elements.find(value => value.msg_idx === reference) ?? elements.find(value => !string(value.msg_idx))
  const originalText = string(quoted?.text)
  const text = originalText ?? string(element?.content)
  const files = quoted ? messageAttachments(quoted) : []
  const previewFiles = files.length ? files : attachments(element?.attachments)
  return {
    ref: quoted?.ref, author, text: text ? displayText(text, originalText && quoted ? quoted : message, nameOf).trim() : undefined,
    attachments: previewFiles.length ? previewFiles : undefined,
    unavailable: !quoted && !text && !previewFiles.length ? true : undefined,
  }
}

export function modelQuote(quote: HistoryQuote | undefined) {
  if (!quote) return
  const { attachments, ...preview } = quote
  return { ...preview, files: attachments?.map(({ name, image }) => ({ name, image })) }
}

export function historyMessage(message: StoredMessage, byReference: ReadonlyMap<string, StoredMessage>, nameOf: (id: string) => string | undefined): HistoryMessage {
  const { ref, raw, ...item } = message
  const reference = quoteReference(message)
  const nickname = item.nickname === item.sender ? '未知成员' : item.nickname
  return { ...item, nickname, text: displayText(item.text, message, nameOf), attachments: messageAttachments(message), quote: reference ? quotePreview(message, reference, byReference.get(reference), nameOf) : undefined }
}
