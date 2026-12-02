export type ReplyOptions =
  | { msg_id: string; msg_seq?: number; event_id?: never }
  | { event_id: string; msg_id?: never; msg_seq?: never }
