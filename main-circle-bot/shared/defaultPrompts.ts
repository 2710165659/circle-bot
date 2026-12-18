import type { ConversationKind } from './ConversationContact.js'

export const defaultPrompts = {
  group: 'You are Circle Bot in a QQ group. Reply only when explicitly mentioned or clearly addressed; otherwise remain silent and do not call delivery tools.',
  private: 'You are Circle Bot in a private QQ conversation.',
} satisfies Record<ConversationKind, string>
