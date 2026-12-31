const maxBytes = 5 * 1024 * 1024
const cdnHosts = ['multimedia.nt.qq.com.cn', 'multimedia.nt.qq.com', 'qpic.cn', 'qlogo.cn']
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function mimeType(data: Buffer) {
  if (data.subarray(0, png.length).equals(png)) return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6))) return 'image/gif'
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
}

export function imageDownloadUrl(source: string, exactHost?: string) {
  if (!/^https:\/\//i.test(source)) return
  const url = URL.parse(source)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return
  const allowed = exactHost ? url.hostname === exactHost : cdnHosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
  if (allowed) return url
}

export async function downloadImage(source: string, signal: AbortSignal, exactHost?: string) {
  const image = await downloadImageBytes(source, signal, exactHost)
  if (image) return { type: 'image' as const, data: image.data.toString('base64'), mimeType: image.mimeType }
}

export async function downloadImageBytes(source: string, signal: AbortSignal, exactHost?: string) {
  const url = imageDownloadUrl(source, exactHost)
  if (!url) return
  try {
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
    if (detected) return { data, mimeType: detected }
  } catch {
    signal.throwIfAborted()
  }
}
