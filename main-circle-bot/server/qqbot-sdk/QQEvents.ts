import type { C2CMessage } from './model/C2CMessage.js'
import type { EventPayload } from './model/EventPayload.js'
import type { GroupMessage } from './model/GroupMessage.js'
import type { ReceivedMessage } from './model/ReceivedMessage.js'

export class QQEvents {
  static parse(text: string): EventPayload {
    const value: unknown = JSON.parse(text)
    if (!value || typeof value !== 'object' || !('op' in value) || !Number.isInteger(value.op)) {
      throw new Error('Invalid QQ event payload')
    }
    return value as EventPayload
  }

  static receive(payload: EventPayload): ReceivedMessage | undefined {
    if (payload.op !== 0) return
    if (payload.t === 'GROUP_MESSAGE_CREATE' || payload.t === 'GROUP_AT_MESSAGE_CREATE') {
      const message = payload.d as GroupMessage | undefined
      if (!isId(message?.id) || !isId(message?.group_openid) || !isId(message?.author?.member_openid)) return
      return { kind: 'group', targetOpenId: message.group_openid, senderOpenId: message.author.member_openid,
        mentionsBot: payload.t === 'GROUP_AT_MESSAGE_CREATE', message }
    }
    if (payload.t === 'C2C_MESSAGE_CREATE') {
      const message = payload.d as C2CMessage | undefined
      if (!isId(message?.id) || !isId(message?.author?.user_openid)) return
      return { kind: 'private', targetOpenId: message.author.user_openid, senderOpenId: message.author.user_openid, message }
    }
  }

  static receiver(onMessage: (message: ReceivedMessage) => void): (payload: EventPayload) => void {
    const seen = new Map<string, number>()
    const ttl = 10 * 60 * 1000
    return (payload) => {
      const received = this.receive(payload)
      if (!received) return

      const { kind, targetOpenId, message } = received
      const key = JSON.stringify([kind, targetOpenId, message.id, kind === 'private' ? String(message.msg_seq ?? 1) : null])
      const now = Date.now()
      for (const [oldKey, expires] of seen) {
        if (expires > now && seen.size < 10_000) break
        seen.delete(oldKey)
      }
      if (seen.has(key)) return

      onMessage(received)
      seen.set(key, now + ttl)
    }
  }
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
