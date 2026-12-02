import type { ImageContent } from '@earendil-works/pi-ai'

const maxBytes = 5 * 1024 * 1024
const maxImages = 4
const cdnHosts = ['multimedia.nt.qq.com.cn', 'multimedia.nt.qq.com', 'qpic.cn', 'qlogo.cn']
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export interface ConversationImages {
  images: ImageContent[]
  unreadable: boolean
}

function mimeType(data: Buffer) {
  if (data.subarray(0, png.length).equals(png)) return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6))) return 'image/gif'
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
}

async function downloadImage(source: string, signal: AbortSignal): Promise<ImageContent | undefined> {
  try {
    const url = new URL(source)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !cdnHosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) return
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) })
    if (!response.body) return
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body.cancel()
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength
      if (size > maxBytes) return
      chunks.push(Buffer.from(chunk))
    }
    const data = Buffer.concat(chunks, size)
    const detected = mimeType(data)
    if (detected) return { type: 'image', data: data.toString('base64'), mimeType: detected }
  } catch {
    signal.throwIfAborted()
  }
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
