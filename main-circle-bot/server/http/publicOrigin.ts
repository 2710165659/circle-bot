function configuredOrigin() {
  const value = process.env.CIRCLE_PUBLIC_ORIGIN?.trim()
  if (!value) return
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid CIRCLE_PUBLIC_ORIGIN')
  }
  return url
}

export const publicOrigin = configuredOrigin()
export const listenHost = process.env.CIRCLE_LISTEN_HOST ?? (publicOrigin?.protocol === 'http:' ? '0.0.0.0' : '127.0.0.1')

export function managementOrigin(host?: string) {
  if (!host) return
  if (publicOrigin && publicOrigin.host === host) return publicOrigin.origin
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return `http://${host}`
}
