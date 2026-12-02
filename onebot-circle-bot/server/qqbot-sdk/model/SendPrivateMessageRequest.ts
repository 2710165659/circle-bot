import type { SendMessageRequest } from './SendMessageRequest.js'

export type SendPrivateMessageRequest =
  | (SendMessageRequest & { is_wakeup?: false })
  | (ExtractContentWithWakeup & { is_wakeup: true })

type ExtractContentWithWakeup = SendMessageRequest & { msg_id?: never; event_id?: never }
