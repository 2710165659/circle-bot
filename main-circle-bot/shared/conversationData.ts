export const maxMemoryLength = 600
export const maxMemories = 32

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
  status: 'pending' | 'sending' | 'sent' | 'cancelled' | 'failed'
  detail: string | null
}

export interface ModelTask {
  kind: 'group' | 'private'
  target: string
  id: string
  prompt: string
  dueAt: number
  status: 'pending' | 'running' | 'completed' | 'failed'
  finishedAt: number | null
  error: string | null
}
