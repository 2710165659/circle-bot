import { imageUrl } from '../../../shared/imageUrl.js'

const avatars = new Map<string, Promise<string | undefined>>()

export async function cachedAvatar(identity: string, source: string | undefined): Promise<string | undefined> {
  const existing = avatars.get(identity)
  if (existing) return existing
  const url = imageUrl(source)
  if (!url) return undefined
  const pending = fetch(`/api/avatar?${new URLSearchParams({ url })}`, { cache: 'no-store' })
    .then(async response => response.ok ? URL.createObjectURL(await response.blob()) : undefined)
    .catch(() => undefined)
  avatars.set(identity, pending)
  return pending
}

