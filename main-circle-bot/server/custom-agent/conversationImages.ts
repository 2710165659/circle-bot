import type { ImageContent } from '@earendil-works/pi-ai'
import { downloadImage } from '../qqbot-sdk/downloadImage.js'

const maxImages = 4

export interface ConversationImages {
  images: ImageContent[]
  unreadable: boolean
}

export async function loadConversationImages(history: readonly { imageUrls?: readonly string[] }[], signal: AbortSignal) {
  const selected: { index: number; url: string }[] = []
  for (let index = history.length - 1; index >= 0 && selected.length < maxImages; index--) {
    for (const url of (history[index].imageUrls ?? []).slice(0, maxImages - selected.length)) selected.push({ index, url })
  }
  const results = await Promise.all(selected.map(async ({ index, url }) => ({ index, image: await downloadImage(url, signal) })))
  const byMessage = new Map<number, ConversationImages>()
  for (const { index, image } of results) {
    const entry = byMessage.get(index) ?? { images: [], unreadable: false }
    if (image) entry.images.push(image)
    else entry.unreadable = true
    byMessage.set(index, entry)
  }
  return byMessage
}
