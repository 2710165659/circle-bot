import { hash } from 'node:crypto'
import { mimeType } from '../qqbot-sdk/downloadImage.js'
import type { ChatEntry } from './GroupAgent.js'

export function contextMessage(entry: ChatEntry) {
  const message = entry.modelInput ?? entry.message ?? { role: entry.role, content: entry.text, timestamp: entry.timestamp }
  const images: { id: string; data: string }[] = []
  function image(source: string) {
    const data = source.replace(/^data:image\/[\w+.-]+;base64,/i, '')
    images.push({ id: hash('sha256', data, 'hex'), data })
    return `[图片 ${images.length}]`
  }
  function display(value: unknown, field?: string): unknown {
    if (typeof value === 'string') {
      if (/^\s*(?:\{|\[)/.test(value) && (value.includes('"b64_json"') || value.includes('"data"') && value.includes('image/'))) {
        let parsed
        try { parsed = JSON.parse(value) } catch { parsed = undefined }
        if (parsed) {
          const count = images.length
          const result = display(parsed)
          if (images.length !== count) return JSON.stringify(result)
        }
      }
      return value.replace(/data:image\/[\w+.-]+(?:;name=[^;,]*)?;base64,([A-Za-z0-9+/]+=*)/gi, (_, data) => image(data))
    }
    if (Array.isArray(value)) return value.map(item => display(item))
    if (!value || typeof value !== 'object') return value
    const record = value as Record<string, unknown>
    const type = record.mimeType ?? record.mediaType
    const isImage = record.type === 'image' || typeof type === 'string' && type.startsWith('image/')
    return Object.fromEntries(Object.entries(record).map(([key, item]) => {
      const encodedImage = key === 'b64_json' || (isImage && key === 'data') || (field === 'image' && key === 'base64')
      return [key, encodedImage && typeof item === 'string' ? image(item) : display(item, key)]
    }))
  }
  return { message: display(message) as typeof message, images }
}

export function contextImage(entry: ChatEntry, id: string) {
  const image = contextMessage(entry).images.find(item => item.id === id)
  if (!image) return
  const data = Buffer.from(image.data, 'base64')
  const type = mimeType(data)
  if (type) return { data, type }
}
