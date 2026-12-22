import type { HistoryMessage } from './LiveMessage.js'

export type TrajectoryKind = 'prompt' | 'request' | 'tool-call' | 'command' | 'error'

export interface TrajectoryEvent {
  id: number
  kind: TrajectoryKind
  timestamp: string
  preview: string
  step?: number
  status?: 'error' | 'cancelled'
  durationMs?: number
}

export interface TrajectoryDetail {
  sections: { label: string; text: string; code?: boolean }[]
  images?: { mimeType: string; data: string }[]
}

export interface TrajectoryContextEntry {
  kind: 'context'
  contextPrompt?: boolean
  index: number
  role: string
  timestamp: string
  preview: string
  content: unknown
  images?: string[]
}

export type ContextView = 'messages' | 'tools' | 'raw'

export interface ContextPage {
  entries: TrajectoryContextEntry[]
  total: number
  toolCount: number
  before?: number
  contextId: string
}
