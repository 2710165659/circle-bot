export class RequestPriority {
  private active = false
  private readonly waiting: { priority: number; signal: AbortSignal; resolve: (release: () => void) => void; reject: (error: unknown) => void; abort: () => void }[] = []

  acquire(priority: number, signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const entry = { priority, signal, resolve, reject, abort: () => {} }
      entry.abort = () => {
        const index = this.waiting.indexOf(entry)
        if (index >= 0) this.waiting.splice(index, 1)
        reject(signal.reason)
      }
      signal.addEventListener('abort', entry.abort, { once: true })
      this.waiting.push(entry)
      this.waiting.sort((a, b) => b.priority - a.priority)
      this.drain()
    })
  }

  private drain() {
    if (this.active) return
    const entry = this.waiting.shift()
    if (!entry) return
    entry.signal.removeEventListener('abort', entry.abort)
    this.active = true
    let released = false
    entry.resolve(() => {
      if (released) return
      released = true
      setImmediate(() => { this.active = false; this.drain() })
    })
  }
}

export interface ConversationRun {
  acquire(signal: AbortSignal): Promise<() => void>
  updates(): import('./GroupAgent.js').ChatEntry[]
}
