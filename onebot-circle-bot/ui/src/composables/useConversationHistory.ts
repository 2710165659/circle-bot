import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { errorText, request } from '../api/request.js'
import { conversationContacts } from '../api/settings.js'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import type { HistoryMessage } from '../../../shared/LiveMessage.js'

export function useConversationHistory(showingTrajectory: Ref<boolean>) {
  const contacts = ref<ConversationContact[]>([])
  const selected = ref<ConversationContact>()
  const messages = ref<HistoryMessage[]>([])
  const contactsError = ref('')
  const messageError = ref('')
  const loading = ref(true)
  const log = ref<HTMLElement>()
  const before = ref<string>()
  const paging = ref(false)
  let timer: ReturnType<typeof setInterval>
  let generation = 0
  let refresh: Promise<void> | undefined
  let refreshAgain = false
  let active = true

  async function list() {
    try {
      const result = await conversationContacts()
      if (!active) return
      contacts.value = result.contacts
      contactsError.value = ''
      if (selected.value) {
        const { id, kind } = selected.value
        const updated = result.contacts.find(contact => contact.id === id && contact.kind === kind)
        if (updated) selected.value = updated
        else selected.value = undefined
      }
    } catch (cause) { if (active) contactsError.value = errorText(cause) }
    finally { loading.value = false }
  }

  async function load(contact: ConversationContact, older = false) {
    const current = generation
    const query = new URLSearchParams({ kind: contact.kind, target: contact.id })
    if (older && before.value) query.set('before', before.value)
    try {
      const incoming = await request<{ messages: HistoryMessage[]; before?: string }>(`/api/messages?${query}`)
      if (!active || current !== generation) return
      const element = showingTrajectory.value ? undefined : log.value
      const previousHeight = element?.scrollHeight ?? 0
      const atBottom = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 48
      messageError.value = ''
      const existing = messages.value
      if (older || existing.length === 0) before.value = incoming.before
      const merged = new Map((older ? [...incoming.messages, ...existing] : [...existing, ...incoming.messages]).map(item => [item.id, item]))
      messages.value = [...merged.values()]
      await nextTick()
      if (!active || current !== generation || !element || showingTrajectory.value || log.value !== element) return
      if (older) log.value.scrollTop += log.value.scrollHeight - previousHeight
      else if (atBottom) log.value.scrollTop = log.value.scrollHeight
    } catch (cause) { if (active && current === generation) messageError.value = errorText(cause) }
  }

  function poll() {
    if (refresh) {
      refreshAgain = true
      return refresh
    }
    refresh = (async () => {
      do {
        refreshAgain = false
      await list()
      if (selected.value && !paging.value) await load(selected.value)
      } while (active && refreshAgain)
    })().finally(() => { refresh = undefined })
    return refresh
  }

  function refreshVisible() { if (!document.hidden) void poll() }

  watch(() => selected.value && JSON.stringify([selected.value.kind, selected.value.id]), () => {
    generation++
    messages.value = []
    messageError.value = ''
    before.value = undefined
    paging.value = false
    if (selected.value) void load(selected.value)
  }, { flush: 'sync' })

  async function earlier() {
    if (!selected.value || !before.value || paging.value) return
    const current = generation
    paging.value = true
    try { await load(selected.value, true) }
    finally { if (current === generation) paging.value = false }
  }

  onMounted(() => {
    poll()
    timer = setInterval(refreshVisible, 4000)
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener('focus', refreshVisible)
  })
  onUnmounted(() => {
    active = false
    clearInterval(timer)
    document.removeEventListener('visibilitychange', refreshVisible)
    window.removeEventListener('focus', refreshVisible)
  })
  return { contacts, selected, messages, contactsError, messageError, loading, log, before, paging, earlier }
}
