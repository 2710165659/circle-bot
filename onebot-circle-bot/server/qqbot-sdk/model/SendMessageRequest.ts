import type { MediaInfo } from './MediaInfo.js'
import type { ReplyOptions } from './ReplyOptions.js'
import type { MessageReference } from './MessageReference.js'
import type { MessageMarkdown } from './MessageMarkdown.js'
import type { MessageKeyboard } from './MessageKeyboard.js'
import type { MessageCard } from './MessageCard.js'

type MessageContent =
  | { msg_type: 0; content: string }
  | { msg_type: 2; markdown: MessageMarkdown; keyboard?: MessageKeyboard }
  | { msg_type: 7; media: MediaInfo }
  | { msg_type: 8; card: MessageCard }

export type SendMessageRequest = MessageContent & (ReplyOptions | {
  msg_id?: never
  msg_seq?: never
  event_id?: never
}) & { message_reference?: MessageReference }
