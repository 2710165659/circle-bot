import { deepSeekToolDescriptions } from '../../../shared/deepSeekTools.js'
import { imageSource, workspacePath, type ReadReference } from '../image/references.js'
import { historyImageSchema } from '../qqbot-mcp-bridge/tools.js'
import { viewSearchImageSchema } from './searchImages.js'
import { z } from 'zod'
import { basename } from 'node:path'

function searchString(maxLength: number) {
  return z.string().trim().min(1)
    .refine(value => [...value].length <= maxLength, `Use at most ${maxLength} characters.`)
    .meta({ maxLength })
}

const searchText = searchString(10_000)
const coordinate = z.number().min(0).max(1).optional()
const region = z.strictObject({
  x_min: coordinate, y_min: coordinate, x_max: coordinate, y_max: coordinate,
}).refine(({ x_min = 0, y_min = 0, x_max = 1, y_max = 1 }) => x_min < x_max && y_min < y_max,
  'The crop must have positive width and height.')

const searchImage = historyImageSchema.partial().extend({
  url: searchString(8192).refine(value => {
    const url = URL.parse(value)
    return /^https?:\/\/[^/\\\s]/i.test(value) && url?.hostname && !url.username && !url.password
  }, 'Use an HTTP(S) URL without credentials.').optional().describe('HTTP(S) image URL.'),
  base64: z.base64().min(1).refine(value => Buffer.byteLength(value, 'base64') <= 32 * 1024 * 1024,
    'Image exceeds 32 MiB.').optional().describe('Raw Base64, up to 32 MiB decoded.'),
  source: imageSource.optional().describe('QQ message ref (m_…), {ref,index?,quoted?} or workspace path.'),
  region: region.optional().describe('Relative crop. Defaults to the whole image.'),
}).refine(({ url, base64, source, ref }) => [url, base64, source, ref].filter(Boolean).length === 1,
  'Provide exactly one of ref, url, base64 or source.')
  .refine(({ ref, index, quoted }) => !!ref || (index === undefined && quoted === undefined),
    'Use index and quoted with a QQ message ref.')

const searchSchema = z.strictObject({
  type: z.enum(['text', 'text_to_image', 'image_to_image']).optional().meta({ default: 'text' }),
  query: searchText.optional().describe('Required except for image_to_image.'),
  image: searchImage.optional().describe('For image_to_image use {ref:"m_…",index?,quoted?} for QQ, {source:path} for workspace, {url} or {base64}.'),
  count: z.number().int().min(1).max(50).optional().describe('Default 10.'),
  ori_question: searchText.nullable().optional().describe('Original user question.'),
  localization: z.string().optional().describe('IP for local results.'),
  need_content: z.boolean().optional().describe('Include page content.'),
}).superRefine(({ type = 'text', query, image }, ctx) => {
  if (type === 'image_to_image') {
    if (!image) ctx.addIssue({ code: 'custom', path: ['image'], message: 'Provide an image for image_to_image.' })
    return
  }
  if (!query) ctx.addIssue({ code: 'custom', path: ['query'], message: `Provide a query for ${type}.` })
  if (image) ctx.addIssue({ code: 'custom', path: ['image'], message: 'Only image_to_image accepts an image.' })
})

const fetchSchema = z.strictObject({ url: z.string().url().describe('HTTP(S) URL.') })
const ocrSchema = z.strictObject({
  file: z.string().min(1).describe('Direct HTTPS or base64 data URL, up to 50 MB. No local paths or redirects.'),
  purpose: z.enum(['text_recognition', 'rich_layout_recognition']).default('text_recognition'),
})

export const deepSeekTools = [
  { ...deepSeekToolDescriptions[0], schema: searchSchema, endpoint: '/tools/search' },
  { ...deepSeekToolDescriptions[1], schema: fetchSchema, endpoint: '/tools/fetch' },
  { ...deepSeekToolDescriptions[2], schema: ocrSchema, endpoint: '/tools/ocr' },
  { ...deepSeekToolDescriptions[3], schema: viewSearchImageSchema },
] as const

export type DeepSeekToolName = typeof deepSeekTools[number]['name']

export async function callDeepSeek(name: string, args: Record<string, unknown>, config: { baseUrl: string; apiKey: string }, signal: AbortSignal, readImage?: ReadReference) {
  const tool = deepSeekTools.find(item => item.name === name)
  if (!tool || !('endpoint' in tool)) throw new Error('Unknown DeepSeek API tool.')
  const endpoint = config.baseUrl.replace(/\/+$/, '').replace(/\/v1(?:\/tools)?$/, '') + '/v1' + tool.endpoint
  if (name === 'deepseek_ocr') {
    const body = ocrSchema.parse(args)
    const input = await ocrFile(body.file, signal)
    const form = new FormData()
    form.set('purpose', body.purpose)
    form.set('file', new Blob([input.data], { type: input.mimeType }), input.filename)
    const response = await fetch(endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}` }, body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    })
    const result = await response.json().catch(() => undefined)
    if (!response.ok) throw new Error(typeof result?.error?.message === 'string' ? result.error.message : `DeepSeek API request failed (${response.status}).`)
    return result
  }
  const body = tool.schema.parse(args)
  if ('image' in body && (body.image?.ref || body.image?.source)) {
    if (!readImage) throw new Error('Conversation image access is unavailable.')
    const { source, region, ...message } = body.image
    let input = source ?? historyImageSchema.parse(message)
    if (typeof input === 'string' && historyImageSchema.shape.ref.safeParse(input).success) input = { ref: input }
    const image = await readImage(typeof input === 'string' ? workspacePath(input) : input)
    body.image = { base64: image.data, region }
  }
  const response = await fetch(endpoint, {
    method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  })
  const result = await response.json().catch(() => undefined)
  if (!response.ok) throw new Error(typeof result?.error?.message === 'string' ? result.error.message : `DeepSeek API request failed (${response.status}).`)
  return result
}

async function ocrFile(source: string, signal: AbortSignal) {
  if (source.startsWith('data:')) {
    const match = source.match(/^data:([^;,]+)(?:;name=([^;,]+))?;base64,([\s\S]*)$/)
    if (!match) throw new Error('Invalid OCR data URL.')
    const data = Buffer.from(match[3], 'base64')
    if (!data.length || data.length > 50 * 1024 * 1024) throw new Error('OCR file is empty or exceeds 50 MB.')
    return { mimeType: match[1], filename: decodeURIComponent(match[2] ?? 'attachment'), data }
  }
  let url: URL
  try { url = new URL(source) } catch { throw new Error('Use an HTTPS URL or a base64 data URL for OCR.') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Expected a valid HTTPS URL for OCR.')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`OCR download failed (${response.status}).`)
  }
  const maxBytes = 50 * 1024 * 1024
  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    await response.body.cancel()
    throw new Error('OCR file exceeds 50 MB.')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    signal.throwIfAborted()
    size += chunk.byteLength
    if (size > maxBytes) {
      await response.body.cancel()
      throw new Error('OCR file exceeds 50 MB.')
    }
    chunks.push(Buffer.from(chunk))
  }
  const filename = basename(decodeURIComponent(url.pathname.split('/').pop() || 'attachment'))
  const mimeType = response.headers.get('content-type')?.split(';', 1)[0].trim() || 'application/octet-stream'
  return { mimeType, filename, data: Buffer.concat(chunks, size) }
}
