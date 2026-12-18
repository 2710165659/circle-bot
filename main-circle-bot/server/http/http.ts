import type { IncomingMessage, ServerResponse } from 'node:http'

export function json(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

export async function rawBody(request: IncomingMessage, limit = 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > limit) {
      request.resume()
      throw new Error('Callback exceeds size limit')
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

export function header(request: IncomingMessage, name: string) {
  const value = request.headers[name]
  return typeof value === 'string' ? value : undefined
}

export function sameOrigin(request: IncomingMessage) {
  const { host, origin } = request.headers
  return request.headers['sec-fetch-site'] !== 'cross-site' &&
    (!origin || origin === `http://${host}` || origin === `https://${host}`)
}
