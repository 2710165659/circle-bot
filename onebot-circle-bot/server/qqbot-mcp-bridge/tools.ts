import { z } from 'zod'

const messageRef = z.string().regex(/^m_[0-9a-f-]{36}$/)
const reference = messageRef.optional().describe('要引用的那一条消息的 ref，从输入消息或历史查询取得')

export const sendSchema = z.strictObject({
  text: z.string().min(1).describe('消息正文，支持 Markdown'),
  reference,
})

const time = z.iso.datetime({ offset: true }).describe('带时区的 ISO 8601 时间，例如 2026-12-02T18:30:00+08:00')

export const historySchema = z.strictObject({
  query: z.string().max(500).optional().describe('正文关键词'),
  start: time.optional(), end: time.optional(),
  direction: z.enum(['received', 'sent']).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  before: z.string().optional().describe('上一页返回的 next'),
  attachments: z.boolean().optional(),
})

export const historyImageToolName = 'qq_view_image'
export const historyImageSchema = z.strictObject({
  ref: messageRef.describe('输入消息或 qq_history 返回的消息 ref'),
  index: z.number().int().min(1).optional().describe('第几张图片，从 1 开始，默认 1，仅对图片计数'),
  quoted: z.boolean().optional().describe('为 true 时查看这条消息所引用的图片'),
})

export const attachmentSchema = z.strictObject({
  source: z.string().min(1).describe('本地路径或 HTTP(S) 下载地址'),
  reference,
})

export const scheduleSchema = z.strictObject({
  send_at: time,
  message: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('text'), text: z.string().trim().min(1) }),
    z.strictObject({ type: z.literal('image'), source: z.string().min(1) }),
    z.strictObject({ type: z.literal('file'), source: z.string().min(1) }),
  ]).describe('文本、图片或文件，source 为本地路径或 HTTP(S) 下载地址'),
})
export const scheduleListSchema = z.strictObject({ limit: z.number().int().min(1).max(100).optional().describe('默认 20'), after: z.string().optional().describe('上一页返回的 next') })
export const scheduleCancelSchema = z.strictObject({ ref: z.string().describe('待取消的定时任务 ref') })
export type ScheduledContent = z.infer<typeof scheduleSchema>['message']
export const scheduledToolNames = ['qq_schedule_send', 'qq_schedule_list', 'qq_schedule_cancel']

export const qqTools = [
  { name: 'qq_send', description: '向当前会话发送消息，可引用一条消息。群聊中可在 text 正文的任意位置插入 <qqbot-at-user id="群成员的 member_openid" /> 来 @ 该成员，可插入多个标签。使用输入消息或 qq_history 的 member_openid（发送者）或 mentions（被提及成员）中的实际值。', schema: sendSchema },
  { name: 'qq_send_image', description: '向当前会话发送图片，可引用一条消息。', schema: attachmentSchema },
  { name: 'qq_send_file', description: '向当前会话发送文件，可引用一条消息。', schema: attachmentSchema },
  { name: 'qq_schedule_send', description: '为当前会话安排一条定时消息。', schema: scheduleSchema },
  { name: 'qq_schedule_list', description: '查询当前会话待发送的定时消息。', schema: scheduleListSchema },
  { name: 'qq_schedule_cancel', description: '取消当前会话的一条待发送定时消息。', schema: scheduleCancelSchema },
  { name: 'qq_history', description: '查询当前会话历史，支持筛选与分页。', schema: historySchema },
  { name: historyImageToolName, description: '查看当前会话中指定消息或其引用里的图片内容。可先用 qq_history 查找图片消息。', schema: historyImageSchema },
] as const
