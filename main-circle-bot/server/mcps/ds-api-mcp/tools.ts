import { deepSeekToolDescriptions } from '../../../shared/deepSeekTools.js'
import { z } from 'zod'
import { basename } from 'node:path'

const searchSchema = z.strictObject({
  query: z.string().trim().min(1).max(128).describe('Search query, up to 128 characters. Supports site:, -site: and quoted exact phrases.'),
  count: z.number().int().min(1).max(50).optional().describe('Maximum number of search results, from 1 to 50; defaults to 10.'),
  ori_question: z.string().trim().min(1).max(128).nullable().optional().describe('Original user question that motivated this search, up to 128 characters. Optional; omit when unavailable.'),
  localization: z.string().optional().describe('Optional IP address used to prioritize geographically relevant results.'),
  need_content: z.boolean().optional().describe('When true, request webpage content in addition to search results.'),
})

const fetchSchema = z.strictObject({ url: z.string().url().describe('Full HTTP or HTTPS URL of the webpage to retrieve.') })
const ocrSchema = z.strictObject({
  file: z.string().min(1).describe('Direct HTTPS download URL or base64 data URL of the document/image, up to 50 MB. HTTPS redirects and local paths are not supported. QQ group attachment URLs may be resolved by the bridge.'),
  purpose: z.enum(['text_recognition', 'rich_layout_recognition']).default('text_recognition').describe('OCR mode: text_recognition for text extraction; rich_layout_recognition to preserve richer layout information. Defaults to text_recognition.'),
})

export const deepSeekTools = [
  { name: 'deepseek_search', description: deepSeekToolDescriptions[0].description, schema: searchSchema, endpoint: '/tools/search' },
  { name: 'deepseek_fetch', description: deepSeekToolDescriptions[1].description, schema: fetchSchema, endpoint: '/tools/fetch' },
  { name: 'deepseek_ocr', description: deepSeekToolDescriptions[2].description, schema: ocrSchema, endpoint: '/tools/ocr' },
] as const

export type DeepSeekToolName = typeof deepSeekTools[number]['name']

export async function callDeepSeek(name: string, args: Record<string, unknown>, config: { baseUrl: string; apiKey: string }, signal: AbortSignal) {
  const tool = deepSeekTools.find(item => item.name === name)
  if (!tool) throw new Error('Unknown DeepSeek tool.')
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
