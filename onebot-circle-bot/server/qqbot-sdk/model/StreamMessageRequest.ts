export interface StreamMessageRequest {
  input_mode?: 'append' | 'replace'
  input_state: 1 | 10
  index: number
  content_type?: 'text' | 'markdown'
  content_raw: string
  msg_id?: string
  msg_seq?: number
  stream_msg_id?: string
  is_wakeup?: boolean
}
