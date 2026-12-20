import { z } from 'zod'
import { repeatSchema } from '../../storage/schedule.js'

const messageRef = z.string().regex(/^m_[0-9a-f-]{36}$/)
const reference = messageRef.optional().describe('Reference of the message to quote, obtained from incoming message metadata or qq_history. Only use references from this conversation.')

export const sendSchema = z.strictObject({
  text: z.string().min(1).describe('Complete user-visible message body. Supports Markdown. Plain assistant output is not delivered to QQ.'),
  reference,
})

const time = z.iso.datetime({ offset: true }).describe('Beijing time (UTC+8) in ISO 8601 format, e.g. 2027-01-01T18:30:00+08:00.')

export const historySchema = z.strictObject({
  query: z.string().max(500).optional().describe('Optional keywords to search in message bodies.'),
  start: time.optional(), end: time.optional(),
  direction: z.enum(['received', 'sent']).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  before: z.string().optional().describe('Pagination cursor returned as next by the previous page.'),
  attachments: z.boolean().optional(),
})

export const historyImageToolName = 'qq_view_image'
export const historyImageSchema = z.strictObject({
  ref: messageRef.describe('Message reference from incoming metadata or qq_history in the current conversation.'),
  index: z.number().int().min(1).optional().describe('Image index, starting at 1; defaults to 1. Counts image attachments only.'),
  quoted: z.boolean().optional().describe('When true, read an image attached to the quoted message instead.'),
})

export const attachmentSchema = z.strictObject({
  source: z.string().min(1).describe('Relative file path in this conversation workspace or an HTTP(S) download URL.'),
  reference,
})

export const scheduleSchema = z.strictObject({
  send_at: time,
  repeat: repeatSchema,
  message: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('text'), text: z.string().trim().min(1) }),
    z.strictObject({ type: z.literal('image'), source: z.string().trim().min(1) }),
    z.strictObject({ type: z.literal('file'), source: z.string().trim().min(1) }),
  ]).describe('Text, image or file content to deliver at send_at. Image and file sources must be relative paths in this conversation workspace or HTTP(S) download URLs.'),
})
export const scheduleUpdateSchema = scheduleSchema.partial().extend({ ref: z.string().min(1) })
export const scheduleListSchema = z.strictObject({ limit: z.number().int().min(1).max(100).optional().describe('Maximum number of scheduled messages to return; defaults to 20.'), after: z.string().optional().describe('Pagination cursor returned as next by the previous page.') })
export const scheduleCancelSchema = z.strictObject({ ref: z.string().describe('Reference of a pending scheduled message to cancel, returned by qq_schedule_send or qq_schedule_list.') })
export type ScheduledContent = z.infer<typeof scheduleSchema>['message']
export const scheduledToolNames = ['qq_schedule_send', 'qq_schedule_update', 'qq_schedule_list', 'qq_schedule_cancel']

export const qqTools = [
  { name: 'qq_send', description: 'Deliver a text or Markdown message to the current QQ conversation, optionally quoting a message. You MUST call this tool for users to see a text reply; ordinary assistant output is internal and invisible to QQ users. Send the complete reply once, then finish without repeating it.', schema: sendSchema },
  { name: 'qq_send_image', description: 'Deliver an image to the current QQ conversation, optionally quoting a message. Users see the image only after this delivery tool succeeds; describing an image or printing its path does not send it.', schema: attachmentSchema },
  { name: 'qq_send_file', description: 'Deliver a file to the current QQ conversation, optionally quoting a message. Users receive a file only through this tool; ordinary assistant output and local paths are invisible to them.', schema: attachmentSchema },
  { name: 'qq_schedule_send', description: 'Schedule a text, image or file for one-time or recurring delivery to the current QQ conversation. Use qq_send for any immediate confirmation users need to see.', schema: scheduleSchema },
  { name: 'qq_schedule_update', description: 'Edit a pending delivery in this conversation by ref. Provide send_at, message or repeat. The original ref is retained.', schema: scheduleUpdateSchema },
  { name: 'qq_schedule_list', description: 'List pending scheduled messages in the current QQ conversation with pagination. Results are internal; call qq_send to share relevant details with the user.', schema: scheduleListSchema },
  { name: 'qq_schedule_cancel', description: 'Cancel one pending scheduled message in the current QQ conversation using its ref. This cannot recall a message already sent. Use qq_send if the user needs confirmation.', schema: scheduleCancelSchema },
  { name: 'qq_history', description: 'Search received and sent messages in the current QQ conversation with filters and pagination. Returns message references for quoting and attachment lookup. Tool results are internal; use QQ delivery tools to show information to users.', schema: historySchema },
  { name: historyImageToolName, description: 'Read an image attached to a message or its quoted message in the current QQ conversation. Find message refs through incoming metadata or qq_history. Requires a multimodal model. This reads the image for the model and does not send it to the user.', schema: historyImageSchema },
] as const
