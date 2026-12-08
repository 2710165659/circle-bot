import type { ReceivedMessage } from '../qqbot-sdk/model/ReceivedMessage.js'

export function messageMentionsBot(received: ReceivedMessage, botId?: string) {
  if (received.kind === 'group' && (received.mentionsBot || received.message.mentions?.some(mention => mention.scope !== 'all' &&
    (mention.is_you === true || (!!botId && (mention.member_openid === botId || mention.id === botId)))))) return true
  if (!botId) return false
  const text = typeof received.message.content === 'string' ? received.message.content : ''
  const escapedId = botId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`<@!?${escapedId}>|<qqbot-at-user\\s+id="${escapedId}"\\s*/>`).test(text)
}
