export interface EventPayload<T = unknown> {
  op: number
  id?: string
  s?: number
  t?: string
  d?: T
}
