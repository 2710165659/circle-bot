import type { GroupMessage } from './GroupMessage.js'
import type { C2CMessage } from './C2CMessage.js'

export type ReceivedMessage =
  | { kind: 'group'; targetOpenId: string; senderOpenId: string; mentionsBot: boolean; message: GroupMessage }
  | { kind: 'private'; targetOpenId: string; senderOpenId: string; message: C2CMessage }
