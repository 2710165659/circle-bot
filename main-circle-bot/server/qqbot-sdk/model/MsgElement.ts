import type { MessageAttachment } from './MessageAttachment.js'
import type { ARKData } from './ARKData.js'

export interface MsgElement {
  msg_idx?: string
  message_type?: number
  content?: string
  attachments?: MessageAttachment[]
  ark_data?: ARKData
  msg_elements?: MsgElement[]
}
