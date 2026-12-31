import { z } from 'zod'
import { repeatSchema } from '../../storage/schedule.js'

const messageRef = z.string().regex(/^m_[0-9a-f-]{36}$/)
const reference = messageRef.optional().describe('Quote a message ref from this chat.')

export const sendSchema = z.strictObject({
  text: z.string().min(1).describe('Markdown body.'),
  reference,
})

const time = z.iso.datetime({ offset: true })

export const historySchema = z.strictObject({
  query: z.string().max(500).optional().describe('Literal substring.'),
  start: time.optional(), end: time.optional(),
  direction: z.enum(['received', 'sent']).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  before: z.string().optional().describe('Previous next cursor.'),
  attachments: z.boolean().optional(),
})

export const historyImageToolName = 'qq_view_image'
export const historyImageSchema = z.strictObject({
  ref: messageRef.describe('Message ref in this chat.'),
  index: z.number().int().min(1).optional().describe('Image number from 1.'),
  quoted: z.boolean().optional().describe('Read from the quoted message.'),
})

export const attachmentSchema = z.strictObject({
  source: z.string().min(1).describe('Workspace path, HTTP(S) URL or, for images, image.ref from deepseek_search.'),
  reference,
})

export const scheduleSchema = z.strictObject({
  send_at: time,
  repeat: repeatSchema,
  message: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('text'), text: z.string().trim().min(1) }),
    z.strictObject({ type: z.literal('image'), source: z.string().trim().min(1) }),
    z.strictObject({ type: z.literal('file'), source: z.string().trim().min(1) }),
  ]).describe('Use workspace paths or HTTP(S) URLs.'),
})
export const scheduleUpdateSchema = scheduleSchema.partial().extend({ ref: z.string().min(1) })
export const scheduleListSchema = z.strictObject({ limit: z.number().int().min(1).max(100).optional().describe('Default 20.'), after: z.string().optional().describe('Previous next cursor.') })
export const scheduleCancelSchema = z.strictObject({ ref: z.string().describe('Pending delivery ref.') })
export type ScheduledContent = z.infer<typeof scheduleSchema>['message']
export const scheduledToolNames = ['qq_schedule_send', 'qq_schedule_update', 'qq_schedule_list', 'qq_schedule_cancel']

export const qqTools = [
  { name: 'qq_send', description: 'Text', schema: sendSchema },
  { name: 'qq_send_image', description: 'Image', schema: attachmentSchema },
  { name: 'qq_send_file', description: 'File', schema: attachmentSchema },
  { name: 'qq_schedule_send', description: 'Create', schema: scheduleSchema },
  { name: 'qq_schedule_update', description: 'Update', schema: scheduleUpdateSchema },
  { name: 'qq_schedule_list', description: 'List', schema: scheduleListSchema },
  { name: 'qq_schedule_cancel', description: 'Cancel', schema: scheduleCancelSchema },
  { name: 'qq_history', description: 'Search this chat. Returns refs for quoting and attachments.', schema: historySchema },
  { name: historyImageToolName, description: 'View an image from a message or quote.', schema: historyImageSchema },
] as const
