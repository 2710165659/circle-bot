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
    if (!this.isCurrent()) throw new Error('当前会话已失效。')
    if (kind && kind !== this.scope.kind) throw new Error('此操作不适用于当前会话。')
  }
}
