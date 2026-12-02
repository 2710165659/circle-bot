import type { MessageAttachment } from './MessageAttachment.js'
import type { MessageScene } from './MessageScene.js'
import type { MsgElement } from './MsgElement.js'
import type { ARKData } from './ARKData.js'

export interface IncomingMessage<Author> {
  id: string
  author: Author
  content: string
  timestamp: string
  msg_seq?: number | string
  message_type?: number
  message_scene?: MessageScene
  attachments?: MessageAttachment[]
  ark_data?: ARKData
  msg_elements?: MsgElement[]
}
