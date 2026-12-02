import type { CurrentUser } from './CurrentUser.js'

export interface GatewayReady {
  version: number
  session_id: string
  user: Pick<CurrentUser, 'id' | 'username' | 'bot'>
  shard: [number, number]
}
