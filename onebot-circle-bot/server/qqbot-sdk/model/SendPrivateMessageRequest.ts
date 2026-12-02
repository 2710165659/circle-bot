import type { InputNotify } from './InputNotify.js'
import type { SendMessageRequest } from './SendMessageRequest.js'

export type SendPrivateMessageRequest =
  | (SendMessageRequest & { is_wakeup?: false })
  | (ExtractContentWithWakeup & { is_wakeup: true })
  | { msg_type: 6; input_notify: InputNotify }

type ExtractContentWithWakeup = SendMessageRequest & { msg_id?: never; event_id?: never }
