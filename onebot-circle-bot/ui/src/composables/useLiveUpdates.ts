import { onUnmounted, watch } from 'vue'
import type { Ref } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'

export function useLiveUpdates(selected: Ref<ConversationContact | undefined>, channel: 'messages' | 'trajectory', refresh: () => void | Promise<void>) {
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let active = true
  let attempt = 0
  let refreshing = false
  let refreshAgain = false

  async function requestRefresh() {
    refreshAgain = true
    if (refreshing) return
    refreshing = true
    try {
      while (refreshAgain && active) {
        refreshAgain = false
        await refresh()
      }
    } finally {
      refreshing = false
      if (refreshAgain && active) void requestRefresh()
    }
  }

  watch(() => selected.value && JSON.stringify([selected.value.kind, selected.value.id]), (_, __, onCleanup) => {
    if (socket) socket.close()
    if (retry) clearTimeout(retry)
    socket = undefined
    retry = undefined
    attempt = 0
    const contact = selected.value
    if (!contact) return
    let subscriptionActive = true
    const query = new URLSearchParams({ kind: contact.kind, target: contact.id, channel })

    function connect() {
      if (!active || !subscriptionActive || !selected.value || document.hidden) return
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(`${protocol}//${location.host}/live?${query}`)
      socket.addEventListener('open', () => {
        if (!subscriptionActive) return
        attempt = 0
        void requestRefresh()
      })
      socket.addEventListener('message', () => { if (subscriptionActive) void requestRefresh() })
      socket.addEventListener('close', schedule)
      socket.addEventListener('error', () => socket?.close())
    }

    function schedule() {
      if (!active || !subscriptionActive || !selected.value || document.hidden || retry) return
      const delay = Math.min(1000 * 2 ** attempt++, 30000)
      retry = setTimeout(() => {
        retry = undefined
        connect()
      }, delay)
    }

    function visibility() {
      if (!document.hidden && socket?.readyState !== WebSocket.OPEN) {
        if (retry) clearTimeout(retry)
        retry = undefined
        connect()
      }
    }

    document.addEventListener('visibilitychange', visibility)
    onCleanup(() => {
      subscriptionActive = false
      document.removeEventListener('visibilitychange', visibility)
      if (retry) clearTimeout(retry)
      retry = undefined
      socket?.close()
      socket = undefined
    })
    connect()
  }, { immediate: true })

  onUnmounted(() => {
    active = false
    if (retry) clearTimeout(retry)
    socket?.close()
  })
}
