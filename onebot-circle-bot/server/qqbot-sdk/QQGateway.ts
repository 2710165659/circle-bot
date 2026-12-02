import type { QQApi } from './QQApi.js'
import { QQEvents } from './QQEvents.js'
import type { EventPayload } from './model/EventPayload.js'
import type { GatewayEndpoint } from './model/GatewayEndpoint.js'
import type { GatewayHello } from './model/GatewayHello.js'
import type { GatewayReady } from './model/GatewayReady.js'

export type GatewayStatus = 'connecting' | 'connected' | 'reconnecting' | 'unavailable' | 'stopped'

export class QQGateway {
  static connect(api: QQApi, onEvent: (event: EventPayload) => void, onStatus: (status: GatewayStatus) => void = () => {}) {
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let delay = 1_000
    let session: string | undefined
    let sequence: number | undefined

    function reconnect() {
      if (stopped) return
      onStatus('reconnecting')
      retry = setTimeout(() => { void connect() }, delay)
      delay = Math.min(delay * 2, 30_000)
    }

    async function connect() {
      try {
        const { url } = await api.request<GatewayEndpoint>('/gateway')
        const token = await api.authorization()
        if (stopped) return
        if (new URL(url).protocol !== 'wss:') throw new Error('Invalid QQ gateway URL')
        const connection = new WebSocket(url)
        socket = connection
        handleConnection(connection, token)
      } catch {
        reconnect()
      }
    }

    function handleConnection(connection: WebSocket, token: string) {
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let waitingForAck = false
      const timeout = setTimeout(() => connection.close(4000, 'Gateway handshake timeout'), 20_000)
      const send = (op: number, d: unknown) => connection.send(JSON.stringify({ op, d }))

      const beat = () => {
        if (connection.readyState !== WebSocket.OPEN) return
        if (waitingForAck) return connection.close(4000, 'Heartbeat timeout')
        waitingForAck = true
        send(1, sequence ?? null)
      }

      connection.addEventListener('message', ({ data }) => {
        if (stopped || connection.readyState !== WebSocket.OPEN) return
        try {
          const event = QQEvents.parse(String(data))
          switch (event.op) {
            case 10: {
              const interval = (event.d as GatewayHello | undefined)?.heartbeat_interval
              if (heartbeat || !Number.isFinite(interval) || !interval || interval <= 0) throw new Error('Invalid gateway hello')
              if (session && sequence !== undefined) send(6, { token, session_id: session, seq: sequence })
              else send(2, { token, intents: 1 << 25, shard: [0, 1] })
              heartbeat = setInterval(beat, interval)
              break
            }
            case 0: {
              onEvent(event)
              if (typeof event.s === 'number') sequence = event.s
              if (event.t === 'READY' || event.t === 'RESUMED') {
                if (event.t === 'READY') session = (event.d as GatewayReady | undefined)?.session_id
                clearTimeout(timeout)
                delay = 1_000
                onStatus('connected')
              }
              break
            }
            case 1:
              waitingForAck = false
              beat()
              break
            case 7:
              connection.close(4000, 'Gateway requested reconnect')
              break
            case 9:
              if (event.d !== true) {
                session = undefined
                sequence = undefined
              }
              connection.close(4000, 'Invalid gateway session')
              break
            case 11:
              waitingForAck = false
              break
          }
        } catch {
          connection.close(4000, 'Gateway event handling failed')
        }
      })

      connection.addEventListener('close', ({ code }) => {
        clearTimeout(timeout)
        clearInterval(heartbeat)
        socket = undefined
        if (stopped) return
        if ([4001, 4002, 4010, 4011, 4012, 4013, 4014, 4914, 4915].includes(code)) {
          onStatus('unavailable')
          return
        }
        if (code === 4006 || code === 4007) {
          session = undefined
          sequence = undefined
        }
        reconnect()
      }, { once: true })
    }

    onStatus('connecting')
    void connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      socket?.close()
      onStatus('stopped')
    }
  }
}
