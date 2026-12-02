import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { QQEvents } from './QQEvents.js'
import type { EventPayload } from './model/EventPayload.js'
import type { WebhookChallenge } from './model/WebhookChallenge.js'
import type { WebhookChallengeResponse } from './model/WebhookChallengeResponse.js'

export class QQWebhookError extends Error {
  constructor(readonly status: 400 | 401, message: string) {
    super(message)
  }
}

export class QQWebhook {
  static receiver(secret: string, onEvent: (event: EventPayload) => void) {
    const secretBytes = Buffer.from(secret)
    if (!secretBytes.length) throw new Error('QQ webhook secret is required')
    const seed = Buffer.alloc(32)
    seed.fill(secretBytes)
    const privateKey = createPrivateKey({
      key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
      format: 'der',
      type: 'pkcs8',
    })
    const publicKey = createPublicKey(privateKey)

    return (body: Buffer, signature?: string, timestamp?: string): WebhookChallengeResponse | { op: 12; d: 0 } => {
      let event: EventPayload
      try {
        event = QQEvents.parse(body.toString('utf8'))
      } catch {
        throw new QQWebhookError(400, 'Invalid QQ callback')
      }

      if (event.op === 13) {
        const challenge = event.d as Partial<WebhookChallenge> | undefined
        if (typeof challenge?.plain_token !== 'string' || !/^[a-z0-9_-]+$/i.test(challenge.plain_token) ||
          typeof challenge.event_ts !== 'string' || !/^\d+$/.test(challenge.event_ts)) {
          throw new QQWebhookError(400, 'Invalid QQ callback challenge')
        }
        const challengeBytes = Buffer.from(challenge.event_ts + challenge.plain_token)
        return { plain_token: challenge.plain_token, signature: sign(null, challengeBytes, privateKey).toString('hex') }
      }

      const signed = Buffer.concat([Buffer.from(timestamp ?? ''), body])
      if (!timestamp || !/^\d+$/.test(timestamp) || !signature || !/^[0-9a-f]{128}$/i.test(signature) ||
        !verify(null, signed, publicKey, Buffer.from(signature, 'hex'))) {
        throw new QQWebhookError(401, 'Invalid QQ callback signature')
      }

      onEvent(event)
      return { op: 12, d: 0 }
    }
  }
}
