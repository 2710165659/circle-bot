import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ImageDraft } from '../../../shared/imageGeneration.js'
import { mimeType } from '../../qqbot-sdk/downloadImage.js'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'
import type { WorkspaceIntegration } from '../workspace/WorkspaceIntegration.js'
import { createImageRequest } from './request.js'

const maxBytes = 16 * 1024 * 1024
const imageSize = z.string().trim().regex(/^(?:auto|[1-9]\d{1,4}x[1-9]\d{1,4})$/)
const generateSchema = z.strictObject({
  prompt: z.string().trim().min(1).max(32000),
  path: z.string().trim().min(1).max(512).optional().describe('Optional workspace-relative filename or path such as art/poster.png. Omit for a unique name in the workspace root.'),
  size: imageSize.optional().describe('Override the configured size for this image. Use WIDTHxHEIGHT such as 1536x1024 (landscape), 1024x1536 (portrait), 1024x1024 or auto.'),
  quality: z.enum(['auto', 'low', 'medium', 'high', 'standard', 'hd']).optional().describe('Override configured quality. GPT Image: auto, low, medium, high. DALL-E: standard or hd.'),
  background: z.enum(['auto', 'opaque', 'transparent']).optional().describe('Transparent backgrounds require a model supporting transparency and PNG or WebP.'),
  output_format: z.enum(['png', 'jpeg', 'webp']).optional().describe('Encoded image format for compatible GPT Image models.'),
  output_compression: z.int().min(0).max(100).optional().describe('Compression level from 0 to 100. Set output_format to jpeg or webp.'),
  style: z.enum(['vivid', 'natural']).optional().describe('DALL-E 3 style only. For other models describe the style in the prompt.'),
}).superRefine((args, ctx) => {
  if (args.output_compression !== undefined && args.output_format !== 'jpeg' && args.output_format !== 'webp') {
    ctx.addIssue({ code: 'custom', path: ['output_compression'], message: 'output_compression 需要指定 jpeg 或 webp 格式。' })
  }
  if (args.background === 'transparent' && args.output_format === 'jpeg') {
    ctx.addIssue({ code: 'custom', path: ['background'], message: '透明背景请使用 png 或 webp 格式。' })
  }
})

export const imageTools = [{
  name: 'image_generate',
  description: 'Generate one image in this conversation workspace. Set size and other optional parameters only when needed and supported by the configured provider. Use the returned path as qq_send_image source to deliver it. Temporary gateway errors are retried internally. Do not repeat failed requests automatically.',
  schema: generateSchema,
}]

const settingsSchema = z.strictObject({
  baseUrl: z.string().trim().max(2048),
  apiKey: z.string().trim().max(4096).regex(/^[\x21-\x7e]*$/).default(''),
  model: z.string().trim().min(1).max(200),
  size: z.union([imageSize, z.string().trim().length(0)]).default(''),
  quality: z.string().trim().max(64).default(''),
})

export function parseImageSettings(input: unknown, current?: ImageDraft): ImageDraft {
  const result = settingsSchema.safeParse(input)
  if (!result.success) throw new Error('请检查生图模型和参数，尺寸可填 1024x1024 或 auto。')
  const url = URL.parse(result.data.baseUrl)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写有效的 Base URL。')
  const baseUrl = url.href.replace(/\/+$/, '')
  const apiKey = result.data.apiKey || (current?.baseUrl === baseUrl ? current.apiKey : '')
  if (!apiKey) throw new Error('请为当前生图服务填写 API Key。')
  return { ...result.data, baseUrl, apiKey }
}

type ImageOptions = Omit<z.infer<typeof generateSchema>, 'prompt' | 'path'>

export async function generateImage(settings: ImageDraft, prompt: string, signal: AbortSignal, options: ImageOptions = {}) {
  const { baseUrl, apiKey, model } = settings
  const { size = settings.size, quality = settings.quality, ...parameters } = options
  const endpoint = baseUrl.endsWith('/images/generations') ? baseUrl : `${baseUrl}/images/generations`
  const request = createImageRequest(apiKey, signal)
  const body = await request(endpoint, 23 * 1024 * 1024, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ model, prompt, n: 1, size: size || undefined, quality: quality || undefined, ...parameters }),
  })
  let item
  try { item = JSON.parse(body.toString('utf8'))?.data?.[0] }
  catch { throw new Error('生图服务返回的 JSON 格式错误。') }
  let data: Buffer
  if (typeof item?.b64_json === 'string') {
    data = Buffer.from(item.b64_json.replace(/^data:image\/[\w+.-]+;base64,/, ''), 'base64')
  } else {
    const url = typeof item?.url === 'string' && URL.parse(item.url)
    if (!url || url.username || url.password || (url.protocol !== 'https:' && url.origin !== new URL(endpoint).origin)) {
      throw new Error('生图服务未返回可用的图片数据或下载地址。')
    }
    data = await request(url, maxBytes)
  }
  const type = mimeType(data)
  if (!type || data.length > maxBytes) throw new Error('需要 16 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。')
  return { data, type }
}

export async function generateWorkspaceImage(workspace: WorkspaceIntegration, scope: ConversationScope, settings: ImageDraft, input: unknown, signal: AbortSignal) {
  const { prompt, path, ...options } = generateSchema.parse(input)
  const name = path?.replaceAll('\\', '/') ?? `image-${randomUUID()}`
  if (name.startsWith('/') || name.split('/').some(part => !part || part === '.' || part === '..' || /[:\0]/.test(part))) {
    throw new Error('请使用当前会话工作区内的相对文件路径。')
  }
  const { data, type } = await generateImage(settings, prompt, signal, options)
  signal.throwIfAborted()
  const extension = type === 'image/jpeg' ? 'jpg' : type.slice(6)
  const suffix = name.split('.').at(-1)?.toLowerCase()
  const matchingExtension = name.includes('.') && (suffix === extension || (suffix === 'jpeg' && extension === 'jpg'))
  const filename = matchingExtension ? name : name.replace(/\.(png|jpe?g|webp|gif)$/i, '') + '.' + extension
  const saved = await workspace.writeImage(scope, filename, data, signal)
  return { ...saved, mimeType: type }
}
