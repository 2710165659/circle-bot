export type ConversationKind = 'group' | 'private'
export const fallbackNames = { group: '全部群聊', private: '全部私聊' } satisfies Record<ConversationKind, string>
export const isFallback = (id: string): id is ConversationKind => id === 'group' || id === 'private'

export interface ConversationContact {
  id: string
  kind: ConversationKind
  name: string
  remark?: string
  avatar?: string
  timestamp?: string
  lastSender?: string
  fallbackName?: boolean
}

export const contactDisplayName = (contact: ConversationContact) => contact.remark ? `${contact.name}（${contact.remark}）` : contact.name
