import type { CurrentUser } from '../server/qqbot-sdk/model/CurrentUser.js'
import type { GatewayStatus } from '../server/qqbot-sdk/QQGateway.js'

export type EventMode = 'websocket' | 'webhook' | 'both' | 'off'

export interface ActivityDay {
  date: string
  received: number
  sent: number
  groups: number
  people: number
}

export interface ManagementOverview extends ManagementStatus {
  activity: ActivityDay[]
  resources: { models: number; services: number; skills: number; enabled: number; total: number }
}

export interface ManagementStatus {
  appId: string | null
  mode: EventMode
  gateway: GatewayStatus
  webhook: 'waiting' | 'verified' | 'receiving' | 'disabled'
  account: Pick<CurrentUser, 'id' | 'username' | 'avatar' | 'bot'> | null
  error?: string
  checkedAt: string
}
