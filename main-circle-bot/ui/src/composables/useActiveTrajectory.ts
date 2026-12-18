import { nextTick, ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import type { ContextPage, ContextView } from '../../../shared/Trajectory.js'
import { errorText, request } from '../api/request.js'
import { useLiveUpdates } from './useLiveUpdates.js'

export function useActiveTrajectory(selected: Ref<ConversationContact | undefined>, enabled: Ref<boolean>, log: Ref<HTMLElement | undefined>) {
  const page = shallowRef<ContextPage>()
  const mode = ref<ContextView>('messages')
  const error = ref('')
  const paging = ref(false)
  let refresh = async (_older = false) => {}
  const selection = [enabled, () => selected.value?.kind, () => selected.value?.id] as const
  watch(selection, () => { mode.value = 'messages' })
  watch([...selection, mode], ([visible, kind, target, view], _, onCleanup) => {
    page.value = undefined
    error.value = ''
    paging.value = false
    if (!visible || !kind || !target) return
    const params = { kind, target, view }
    let active = true
    let loading = false
    let reload = false
    let earlier = false
    async function load(older = false) {
      if (!active || document.hidden || (older && (!page.value?.before || paging.value))) return
      if (loading) {
        if (older) earlier = true
        else reload = true
        return
      }
      loading = true
      paging.value = older
      const previous = page.value
      const query = new URLSearchParams(params)
      const before = older ? previous?.before : undefined
      if (before) query.set('before', String(before))
      try {
        const result = await request<ContextPage>(`/api/trajectory?${query}`)
        if (!active) return
        const element = log.value
        const height = element?.scrollHeight ?? 0
        const top = element?.scrollTop ?? 0
        const atBottom = height - top - (element?.clientHeight ?? 0) < 48
        const same = previous && previous.contextId === result.contextId && result.total >= previous.total
        if (before) {
          if (!same || result.entries.at(-1)?.index !== before - 1) {
            reload = true
            return
          }
          result.entries.push(...previous.entries)
          if (result.total !== previous.total) reload = true
        } else if (same && view === 'messages' && result.before && result.before <= previous.total) {
          const boundary = result.before
          const retained = previous.entries.filter(entry => entry.index < boundary)
          result.entries = [...retained, ...result.entries]
          result.before = previous.before
        }
        page.value = result
        error.value = ''
        await nextTick()
        if (!active || !log.value || view !== 'messages') return
        if (older) log.value.scrollTop = top + log.value.scrollHeight - height
        else if (!same || atBottom) log.value.scrollTop = log.value.scrollHeight
      } catch (cause) {
        if (active) error.value = errorText(cause)
      } finally {
        loading = false
        if (active) {
          paging.value = false
          if (earlier) {
            earlier = false
            void load(true)
          } else if (reload) {
            reload = false
            void load()
          }
        }
      }
    }
    refresh = load
    void load()
    onCleanup(() => { active = false })
  })

  useLiveUpdates(selected, 'trajectory', () => refresh())
  function onScroll() {
    if (enabled.value && mode.value === 'messages' && log.value && log.value.scrollTop <= 1) void refresh(true)
  }
  return { page, mode, error, paging, onScroll, earlier: () => refresh(true) }
}
