import { z } from 'zod'

const image = z.strictObject({
  mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  data: z.string().min(1).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
  name: z.string().optional()
})
const prompt = z.string().refine(value => value.trim().length > 0, 'Prompt must contain non-whitespace text.')
const key = z.string().min(1).max(500)
const waitMs = z.number().int().min(0).max(300000)

const sessionId = z.string().min(1).optional().describe('Target DSH session ID. Circle Bot supplies the current conversation session when omitted.')
const sendSessionId = z.string().min(1).optional().describe('Omit for a fresh session. Pass a previous sessionId only to continue that task in this workspace.')
const source = z.strictObject({ appId: z.string().regex(/^[\w-]{1,100}$/), kind: z.enum(['group', 'private']), target: z.string().regex(/^[\w-]{1,200}$/) })

const definitions = {
  dsh_new_session: {
    description: 'Open a new DSH session in the source conversation workspace. Returns sessionId and workspaceId. Completion of an initial task is automatically reported as a system event; do not poll. Optionally submit an initial prompt asynchronously; use the returned ID with dsh_send, dsh_status and dsh_history.',
    schema: z.strictObject({ source: source.optional(), agentPreset: z.string().min(1).optional(), prompt: prompt.optional(), idempotencyKey: key }),
    readOnly: false
  },
  dsh_list_sessions: {
    description: 'List DSH sessions with cursor pagination. Pass nextCursor back as cursor. Optionally filter by workspaceId.',
    schema: z.strictObject({ source: source.optional(), limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional(), workspaceId: z.string().optional() }),
    readOnly: true
  },
  dsh_send: {
    description: 'Submit one task asynchronously in a new session unless sessionId is explicitly provided. Circle Bot automatically provides a system completion event with status and results. Do not poll status/history to await completion; use them only for explicit progress inquiries or detailed history. Reuse the same idempotencyKey only when retrying the same task.',
    schema: z.strictObject({ source: source.optional(), sessionId: sendSessionId, prompt, idempotencyKey: key, mode: z.enum(['queue', 'steer']).default('queue'), images: z.array(image).optional() }),
    readOnly: false
  },
  dsh_status: {
    description: 'Read session execution state. Optional waitMs waits for idle, pending input, or timeout. Retrieve replies only through dsh_history.',
    schema: z.strictObject({ source: source.optional(), sessionId, waitMs: waitMs.default(0) }),
    readOnly: true
  },
  dsh_history: {
    description: 'Read session history. For progress use role=assistant for replies, provisional streaming text and recent tool statuses. includeToolCalls adds full tool details. sinceSeq defaults to -1; resume messages from nextSeq while hasMore. Do not poll for completion.',
    schema: z.strictObject({ source: source.optional(), sessionId, sinceSeq: z.number().int().min(-1).max(Number.MAX_SAFE_INTEGER).default(-1), role: z.enum(['user', 'assistant', 'tool', 'all']).default('all'), includeToolCalls: z.boolean().default(false), maxCharsPerMessage: z.number().int().min(1).max(100000).default(20000) }),
    readOnly: true
  },
  dsh_interrupt: {
    description: 'Cancel the active turn and background jobs owned by this session, even when idle. Optionally clear queued input and wait up to waitMs for idle or pending input. Cancellation admission does not guarantee the turn has stopped.',
    schema: z.strictObject({ source: source.optional(), sessionId, clearQueue: z.boolean().default(false), waitMs: waitMs.default(0) }),
    readOnly: false
  },
  dsh_send_batch: {
    description: 'Queue all prompts in one new session unless sessionId is explicitly provided. Retry with the same idempotencyKey and identical prompts after partial failure; accepted items are deduplicated by DSH.',
    schema: z.strictObject({ source: source.optional(), sessionId: sendSessionId, prompts: z.array(prompt).min(1).max(100), idempotencyKey: key }),
    readOnly: false
  }
}

export const tools = Object.entries(definitions).map(([name, definition]) => ({
  name,
  description: definition.description,
  inputSchema: z.toJSONSchema(definition.schema),
  annotations: { readOnlyHint: definition.readOnly, destructiveHint: name === 'dsh_interrupt', idempotentHint: !['dsh_new_session', 'dsh_interrupt'].includes(name), openWorldHint: false }
}))

export function parseToolArguments(name, args) {
  const definition = definitions[name]
  if (!Object.hasOwn(definitions, name)) throw new Error(`Unknown tool: ${name}`)
  return definition.schema.parse(args)
}
