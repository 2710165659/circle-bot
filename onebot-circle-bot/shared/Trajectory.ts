import type { HistoryMessage } from './LiveMessage.js'

export type TrajectoryKind = 'prompt' | 'request' | 'thinking' | 'output' | 'tool-call' | 'tool-result' | 'command' | 'error'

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

export type TrajectoryContextEntry =
  | { kind: 'message'; message: HistoryMessage; events: TrajectoryEvent[] }
  | { kind: 'summary'; text: string; timestamp: string }
