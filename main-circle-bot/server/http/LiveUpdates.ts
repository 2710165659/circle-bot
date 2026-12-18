import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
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

  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, url: URL) {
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
  }

  publish(scope: ConversationScope, channel: Channel) {
    const payload = JSON.stringify({ type: 'update', channel })
    for (const client of this.#clients) {
      if (client.scope.kind !== scope.kind || client.scope.target !== scope.target || (client.scope.appId && client.scope.appId !== scope.appId) || client.channel !== channel) continue
      if (client.socket.readyState === client.socket.OPEN) client.socket.send(payload)
    }
  }
}
