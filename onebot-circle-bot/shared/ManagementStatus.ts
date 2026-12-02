import type { CurrentUser } from '../server/qqbot-sdk/model/CurrentUser.js'
import type { GatewayStatus } from '../server/qqbot-sdk/QQGateway.js'

export type EventMode = 'websocket' | 'webhook' | 'both' | 'off'

export interface ManagementStatus {
  appId: string | null
  mode: EventMode
  gateway: GatewayStatus
  webhook: 'waiting' | 'verified' | 'receiving' | 'disabled'
  account: Pick<CurrentUser, 'id' | 'username' | 'avatar' | 'bot'> | null
  error?: string
  checkedAt: string
}
