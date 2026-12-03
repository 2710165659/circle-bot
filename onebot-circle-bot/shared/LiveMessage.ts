export interface LiveMessage {
  id: string
  conversation: string
  sender: string
  nickname: string
  avatar?: string
  text: string
  timestamp: string
  images: { url: string; label: string }[]
}
export interface HistoryAttachment { name: string; url?: string; size?: number; image: boolean }
export interface HistoryQuote { author?: string; text?: string }
export interface HistoryMessage extends LiveMessage {
  direction: 'received' | 'sent'
  attachments: HistoryAttachment[]
  quote?: HistoryQuote
  recalled: boolean
}
