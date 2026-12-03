import { imageUrl } from '../../shared/imageUrl.js'
import type { HistoryAttachment, HistoryMessage, HistoryQuote } from '../../shared/LiveMessage.js'
import type { StoredMessage } from '../qqbot-mcp-bridge/MessageStore.js'

function object(value: unknown) {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}
function string(value: unknown) { return typeof value === 'string' && value.trim() ? value : undefined }
function array(value: unknown) { return Array.isArray(value) ? value.map(object) : [] }

function attachments(message: StoredMessage) {
  const files: HistoryAttachment[] = array(message.raw.attachments).map(file => ({
    name: string(file.filename) ?? '附件文件', url: imageUrl(file.url),
    size: typeof file.size === 'number' && file.size > 0 ? file.size : undefined,
    image: string(file.content_type)?.startsWith('image/') ?? false,
  }))
  for (const image of message.images) {
    if (!files.some(file => file.url === image.url)) files.push({ name: image.label, url: image.url, image: true })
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
  return string(object(message.raw.message_reference).message_id) ?? sceneIndex(message, 'ref_msg_idx') ?? string(array(message.raw.msg_elements)[0]?.msg_idx)
}

function displayText(text: string, message: StoredMessage, nameOf: (id: string) => string | undefined) {
  const mentions = array(message.raw.mentions)
  return text.replace(/<@!?([\w-]+)>/g, (_, id: string) => {
    const mention = mentions.find(item => item.id === id || item.member_openid === id)
    return `@${id === 'all' || mention?.scope === 'all' ? '全体成员' : string(mention?.member_nickname) ?? string(mention?.username) ?? nameOf(id) ?? (mention?.is_you ? 'Circle Bot' : '未知成员')}`
  })
}

function quotePreview(message: StoredMessage, quoted: StoredMessage | undefined, nameOf: (id: string) => string | undefined): HistoryQuote {
  if (quoted) return {
    author: quoted.nickname === quoted.sender ? undefined : quoted.nickname,
    text: quoted.recalled ? '消息已撤回' : displayText(quoted.text, quoted, nameOf).trim() || attachments(quoted).map(file => file.name).join('、') || '引用消息',
  }
  const element = array(message.raw.msg_elements)[0]
  const text = string(element?.content) ?? array(element?.attachments).map(file => string(file.filename) ?? '附件文件').join('、')
  return { text: text ? displayText(text, message, nameOf) : undefined }
}

export function historyMessage(message: StoredMessage, byReference: ReadonlyMap<string, StoredMessage>, nameOf: (id: string) => string | undefined): HistoryMessage {
  const { ref, raw, ...item } = message
  const reference = quoteReference(message)
  const nickname = item.nickname === item.sender ? '未知成员' : item.nickname
  return { ...item, nickname, text: displayText(item.text, message, nameOf), attachments: attachments(message), quote: reference ? quotePreview(message, byReference.get(reference), nameOf) : undefined }
}
