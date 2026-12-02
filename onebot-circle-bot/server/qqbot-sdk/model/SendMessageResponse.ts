import type { MessageExtInfo } from './MessageExtInfo.js'

export interface SendMessageResponse {
  id: string
  timestamp: string
  ext_info?: MessageExtInfo
}
