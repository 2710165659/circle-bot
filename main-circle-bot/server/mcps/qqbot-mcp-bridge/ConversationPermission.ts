import type { QQApi } from '../../qqbot-sdk/QQApi.js'
import type { ConversationScope } from './MessageStore.js'

export class ConversationPermission {
  constructor(
    readonly scope: Readonly<ConversationScope>,
    readonly api: QQApi,
    readonly messageId: string,
    readonly messageRef: string,
    readonly sender: string,
    readonly signal: AbortSignal,
    private readonly isCurrent: () => boolean,
  ) {}

  check(kind?: ConversationScope['kind']) {
    this.signal.throwIfAborted()
    if (!this.isCurrent()) throw new Error('Conversation is no longer active.')
    if (kind && kind !== this.scope.kind) throw new Error('Operation unavailable in this conversation.')
  }
}
