import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import type { Server } from 'node:http'
import type { ConversationScope } from '../mcps/qqbot-mcp-bridge/MessageStore.js'

type Channel = 'messages' | 'trajectory'

interface Client {
  socket: WebSocket
  scope: ConversationScope
  channel: Channel
  alive: boolean
}

export class LiveUpdates {
  #clients = new Set<Client>()
  #server = new WebSocketServer({ noServer: true })
  #heartbeat = setInterval(() => {
    for (const client of this.#clients) {
      if (!client.alive) {
        client.socket.terminate()
        this.#clients.delete(client)
        continue
      }
      client.alive = false
      client.socket.ping()
    }
  }, 20_000)

  constructor() { this.#heartbeat.unref() }

  attach(server: Server) {
    server.on('upgrade', (request, socket, head) => {
      const host = request.headers.host
      const origin = request.headers.origin
      if (!host || !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return socket.destroy()
      if (origin) {
        try { if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(new URL(origin).host)) return socket.destroy() }
        catch { return socket.destroy() }
      }
      const url = new URL(request.url ?? '/', `http://${host}`)
      const kind = url.searchParams.get('kind')
      const target = url.searchParams.get('target')
      const channel = url.searchParams.get('channel')
      if (url.pathname !== '/live' || !target || (kind !== 'group' && kind !== 'private') || (channel !== 'messages' && channel !== 'trajectory')) return socket.destroy()
      this.#server.handleUpgrade(request, socket, head, connection => {
        const client: Client = { socket: connection, channel, scope: { appId: '', kind, target }, alive: true }
        this.#clients.add(client)
        connection.on('pong', () => { client.alive = true })
        connection.on('close', () => this.#clients.delete(client))
      })
    })
  }

  publish(scope: ConversationScope, channel: Channel) {
    const payload = JSON.stringify({ type: 'update', channel })
    for (const client of this.#clients) {
      if (client.scope.kind !== scope.kind || client.scope.target !== scope.target || (client.scope.appId && client.scope.appId !== scope.appId) || client.channel !== channel) continue
      if (client.socket.readyState === client.socket.OPEN) client.socket.send(payload)
    }
  }
}
