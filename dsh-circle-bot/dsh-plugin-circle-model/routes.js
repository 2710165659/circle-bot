export function registerModelRoutes(webServer, store, sync, select) {
  return webServer.register({ kind: 'exact', path: '/circle-model/settings', handler: async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    if (!['GET', 'POST'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return }
    try {
      if (req.method === 'POST') {
        const origin = req.headers.origin
        if (origin && !['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Invalid request origin.')
        let size = 0
        const chunks = []
        for await (const chunk of req) {
          size += chunk.length
          if (size > 65536) throw new Error('Request body too large.')
          chunks.push(chunk)
        }
        await store.save(JSON.parse(Buffer.concat(chunks).toString()))
      }
      await sync()
      if (req.method === 'POST') select()
      res.end(JSON.stringify(store.snapshot()))
    } catch (error) {
      res.writeHead(400)
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
    }
  } })
}
