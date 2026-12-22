import { z } from 'zod'
import type { ImageContent } from '@earendil-works/pi-ai'
import { historyImageSchema } from '../qqbot-mcp-bridge/tools.js'

export const imageSource = z.union([z.string().trim().min(1).max(4096), historyImageSchema])
type Source = z.infer<typeof imageSource>
export type ReadReference = (source: Source) => Promise<ImageContent>
type Reference = string | ImageContent
export interface ImageReferences { images: Reference[]; mask?: Reference }

export function workspacePath(path: string) {
  const name = path.replaceAll('\\', '/')
  if (name.startsWith('/') || name.split('/').some(part => !part || part === '.' || part === '..' || /[:\0]/.test(part))) {
    throw new Error('请使用当前会话工作区内的相对文件路径。')
  }
  return name
}

export async function readReferences(sources: Source[], mask: Source | undefined, read: ReadReference, signal: AbortSignal): Promise<ImageReferences> {
  let bytes = 0
  async function resolve(source: Source, isMask = false) {
    signal.throwIfAborted()
    if (typeof source === 'string') {
      if (/^https:\/\//i.test(source)) {
        const url = URL.parse(source)
        if (!url || url.username || url.password) throw new Error('请使用不含登录凭据的 HTTPS 图片地址。')
        return source
      }
      source = source.startsWith('ref:') ? historyImageSchema.parse({ ref: source.slice(4) }) : workspacePath(source)
    }
    const image = await read(source)
    if (isMask && image.mimeType !== 'image/png') throw new Error('蒙版需要 PNG 图片。')
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType)) throw new Error('参考图仅支持 PNG、JPEG 或 WebP。')
    bytes += Buffer.byteLength(image.data, 'base64')
    if (bytes > 32 * 1024 * 1024) throw new Error('上传的参考图和蒙版合计不能超过 32 MB。')
    return image
  }
  const images = []
  for (const source of sources) images.push(await resolve(source))
  return { images, mask: mask ? await resolve(mask, true) : undefined }
}

function imageUrl(image: Reference) {
  return { image_url: typeof image === 'string' ? image : `data:${image.mimeType};base64,${image.data}` }
}

export function editBody(parameters: Record<string, unknown>, { images, mask }: ImageReferences) {
  if (images.some(image => typeof image === 'string') || typeof mask === 'string') {
    return JSON.stringify({ ...parameters, images: images.map(imageUrl), mask: mask ? imageUrl(mask) : undefined })
  }
  const form = new FormData()
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== undefined) form.set(key, String(value))
  }
  function append(key: string, image: ImageContent, name: string) {
    const file = new Blob([Buffer.from(image.data, 'base64')], { type: image.mimeType })
    form.append(key, file, `${name}.${image.mimeType.slice(6)}`)
  }
  images.forEach((image, index) => {
    if (typeof image !== 'string') append(images.length === 1 ? 'image' : 'image[]', image, `image-${index + 1}`)
  })
  if (mask) append('mask', mask, 'mask')
  return form
}
