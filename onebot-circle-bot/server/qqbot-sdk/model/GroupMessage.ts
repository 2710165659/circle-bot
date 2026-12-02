import type { IncomingMessage } from './IncomingMessage.js'
import type { GroupMentionsUser } from './GroupMentionsUser.js'
import type { GroupUser } from './GroupUser.js'

export interface GroupMessage extends IncomingMessage<GroupUser> {
  group_openid: string
  union_group_openid?: string
  mentions?: GroupMentionsUser[]
}
