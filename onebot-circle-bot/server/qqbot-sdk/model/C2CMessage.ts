import type { IncomingMessage } from './IncomingMessage.js'
import type { C2CUser } from './C2CUser.js'

export interface C2CMessage extends IncomingMessage<C2CUser> {}
