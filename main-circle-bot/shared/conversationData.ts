export const maxMemoryLength = 600
export const maxMemories = 32
export const repeatOptions = ['once', 'hourly', 'daily', 'weekly', 'monthly'] as const
export type Repeat = typeof repeatOptions[number]

export interface Memory {
  id: string
  content: string
  updatedAt: number
}

export interface ConversationMemory extends Memory {
  kind: 'group' | 'private'
  target: string
}

export interface ScheduledMessage {
  kind: 'group' | 'private'
  target: string
  ref: string
  version: number
  content: { type: 'text'; text: string } | { type: 'image' | 'file'; source: string }
  at: number
  repeat: Repeat
  status: 'pending' | 'sending' | 'sent' | 'cancelled' | 'failed'
  detail: string | null
}

export interface ModelTask {
  kind: 'group' | 'private'
  target: string
  id: string
  version: number
  prompt: string
  dueAt: number
  repeat: Repeat
  status: 'pending' | 'running' | 'completed' | 'failed'
  finishedAt: number | null
  error: string | null
}
