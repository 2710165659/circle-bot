import { z } from 'zod'
import { downloadImage, imageDownloadUrl } from '../../qqbot-sdk/downloadImage.js'
import type { ConversationScope, MessageStore } from '../qqbot-mcp-bridge/MessageStore.js'

export const searchImageHost = 'search-image.deepseeksvc.com'
const category = 'deepseek_image'
const lifetime = 7 * 24 * 60 * 60 * 1000
const imageRef = /^r_[0-9a-f-]{36}$/

interface SearchImage {
  original?: string
  thumbnail?: string
  expiresAt: number
}

export const viewSearchImageSchema = z.strictObject({
  ref: z.string().regex(imageRef).describe('Copy image.ref from a search result.'),
  size: z.enum(['thumbnail', 'original']).optional().describe('Defaults to thumbnail with original as fallback.'),
})

export function searchImageLink(value: unknown) {
  if (typeof value === 'string' && imageDownloadUrl(value, searchImageHost)) return value
}

export function prepareSearchImages(store: MessageStore, scope: ConversationScope, result: unknown) {
  if (!result || typeof result !== 'object' || !('results' in result) || !Array.isArray(result.results)) return
  store.removeExpiredHandles(category)
  const expiresAt = Date.now() + lifetime
  for (const item of result.results) {
    const image = item?.image
    if (!image || typeof image !== 'object') continue
    delete image.ref
    const original = searchImageLink(image.url)
    const thumbnail = searchImageLink(image.thumbnail_url)
    if (!original && !thumbnail) continue
    delete image.originurl
    image.ref = store.handle(scope, category, { original, thumbnail, expiresAt })
  }
}

function resolveImage(store: MessageStore, scope: ConversationScope, ref: string) {
  const image = store.resolve<SearchImage>(scope, category, ref)
  if (image.expiresAt <= Date.now()) throw new Error('Search image expired. Run deepseek_search again.')
  return image
}

export function searchImageSource(store: MessageStore, scope: ConversationScope, source: string) {
  if (!imageRef.test(source)) return
  const { original, thumbnail } = resolveImage(store, scope, source)
  return original ?? thumbnail
}

export async function viewSearchImage(store: MessageStore, scope: ConversationScope, args: unknown, signal: AbortSignal) {
  const { ref, size } = viewSearchImageSchema.parse(args)
  const { original, thumbnail } = resolveImage(store, scope, ref)
  if (size === 'original' && !original) throw new Error('Only a thumbnail is available. Use size=thumbnail.')
  if (size !== 'original' && thumbnail && thumbnail !== original) {
    const image = await downloadImage(thumbnail, signal, searchImageHost)
    if (image) return { ref, size: 'thumbnail', image }
  }
  if (original) {
    const image = await downloadImage(original, signal, searchImageHost)
    if (image) return { ref, size: 'original', image }
  }
  throw new Error('Cannot read this search image. Check the size (5 MiB maximum), choose another result or search again for fresh links.')
}
