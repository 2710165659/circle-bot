import type { HistoryMessage } from '../../../../shared/LiveMessage.js'

const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

export function messageTime(timestamp: string) {
  const stamp = Date.parse(timestamp)
  return Number.isFinite(stamp) ? date.format(stamp) : ''
}

export function messageText({ direction, attachments, text }: HistoryMessage) {
  if (direction === 'sent' && attachments.length && /^\[(图片|文件)\]/.test(text)) return ''
  return text.trim() ? text : ''
}
