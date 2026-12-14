import { timingSafeEqual } from 'node:crypto'

export function tokenValidator(token) {
  if (!token?.trim()) throw new Error('CIRCLE_DSH_API_TOKEN is required to protect DSH Web.')
  const expected = Buffer.from(`Bearer ${token}`)
  return headers => {
    const header = headers instanceof Headers ? headers.get('authorization') : headers.authorization
    const actual = Buffer.from(typeof header === 'string' ? header : '')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }
}

export function installApiAuth(server, token) {
  const valid = tokenValidator(token)
  const original = server.emit
  function emit(event, ...args) {
    if (event === 'request' || event === 'upgrade') {
      const [request, response] = args
      if (!valid(request.headers)) {
        if (event === 'request') {
          response.writeHead(401, { 'WWW-Authenticate': 'Bearer', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          response.end(JSON.stringify({ error: 'Unauthorized' }))
        } else response.end('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Bearer\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
        return true
      }
    }
    return original.call(this, event, ...args)
  }
  server.emit = emit
  return () => { if (server.emit === emit) server.emit = original }
}
