import { z } from 'zod'
import { basename } from 'node:path'

const searchSchema = z.strictObject({
  query: z.string().trim().min(1).max(128).describe('搜索词，支持 site:、-site: 和引号语法'),
  count: z.number().int().min(1).max(50).optional().describe('结果数量，默认 10'),
  ori_question: z.string().trim().min(1).max(128).nullable().optional().describe('触发搜索的用户原始问题'),
  localization: z.string().optional().describe('优先返回本地化结果的 IP 地址'),
  need_content: z.boolean().optional().describe('是否返回网页正文'),
})

const fetchSchema = z.strictObject({ url: z.string().url().describe('要抓取的网页 URL') })
const ocrSchema = z.strictObject({
  file: z.string().min(1).describe('待识别文件的 HTTP(S) URL 或 base64 data URL'),
  purpose: z.enum(['text_recognition', 'rich_layout_recognition']).default('text_recognition').describe('识别模式，默认 text_recognition'),
})

export const deepSeekTools = [
  { name: 'deepseek_search', description: '使用 DeepSeek 搜索网页并返回结构化结果。', schema: searchSchema, endpoint: '/tools/search' },
  { name: 'deepseek_fetch', description: '使用 DeepSeek 抓取网页正文。', schema: fetchSchema, endpoint: '/tools/fetch' },
  { name: 'deepseek_ocr', description: '使用 DeepSeek OCR 识别 PDF、Office 文档或图片中的文字。', schema: ocrSchema, endpoint: '/tools/ocr' },
] as const

export type DeepSeekToolName = typeof deepSeekTools[number]['name']

export async function callDeepSeek(name: string, args: Record<string, unknown>, config: { baseUrl: string; apiKey: string }, signal: AbortSignal) {
  const tool = deepSeekTools.find(item => item.name === name)
  if (!tool) throw new Error('未知 DeepSeek 工具。')
  if (name === 'deepseek_ocr') {
    const body = ocrSchema.parse(args)
    const input = await ocrFile(body.file, signal)
    const form = new FormData()
    form.set('purpose', body.purpose)
    form.set('file', new Blob([input.data], { type: input.mimeType }), input.filename)
    const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/v1${tool.endpoint}`, {
      method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}` }, body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    })
    const result = await response.json().catch(() => undefined)
    if (!response.ok) throw new Error(typeof result?.error?.message === 'string' ? result.error.message : `DeepSeek API 请求失败（${response.status}）。`)
    return result
  }
  const body = tool.schema.parse(args)
  const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/v1${tool.endpoint}`, {
    method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  })
  const result = await response.json().catch(() => undefined)
  if (!response.ok) throw new Error(typeof result?.error?.message === 'string' ? result.error.message : `DeepSeek API 请求失败（${response.status}）。`)
  return result
}

async function ocrFile(source: string, signal: AbortSignal) {
  if (source.startsWith('data:')) {
    const match = source.match(/^data:([^;,]+)(?:;name=([^;,]+))?;base64,([\s\S]*)$/)
    if (!match) throw new Error('OCR 文件 data URL 格式无效。')
    const data = Buffer.from(match[3], 'base64')
    if (!data.length || data.length > 50 * 1024 * 1024) throw new Error('OCR 文件为空或超过 50 MB。')
    return { mimeType: match[1], filename: decodeURIComponent(match[2] ?? 'attachment'), data }
  }
  let url: URL
  try { url = new URL(source) } catch { throw new Error('OCR 文件必须使用 HTTPS URL 或 base64 data URL。') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('OCR 文件必须使用有效的 HTTPS URL。')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`下载 OCR 文件失败（${response.status}）。`)
  }
  const maxBytes = 50 * 1024 * 1024
  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    await response.body.cancel()
    throw new Error('OCR 文件超过 50 MB。')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    signal.throwIfAborted()
    size += chunk.byteLength
    if (size > maxBytes) {
      await response.body.cancel()
      throw new Error('OCR 文件超过 50 MB。')
    }
    chunks.push(Buffer.from(chunk))
  }
  const filename = basename(decodeURIComponent(url.pathname.split('/').pop() || 'attachment'))
  const mimeType = response.headers.get('content-type')?.split(';', 1)[0].trim() || 'application/octet-stream'
  return { mimeType, filename, data: Buffer.concat(chunks, size) }
}
