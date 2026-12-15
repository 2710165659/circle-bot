export const maxMemoryLength = 600
export const maxMemories = 32

export interface Memory {
  id: string
  content: string
  updatedAt: number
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
