import { nextTick, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import type { TrajectoryContextEntry } from '../../../shared/Trajectory.js'
import { errorText, request } from '../api/request.js'

export function useActiveTrajectory(selected: Ref<ConversationContact | undefined>, enabled: Ref<boolean>, log: Ref<HTMLElement | undefined>) {
  const entries = ref<TrajectoryContextEntry[]>()
  const error = ref('')

  watch([enabled, () => selected.value?.kind, () => selected.value?.id], ([visible, kind, target], _, onCleanup) => {
    entries.value = undefined
    error.value = ''
    if (!visible || !kind || !target) return
    const query = new URLSearchParams({ kind, target })
    let active = true
    let loading = false

    async function load() {
      if (loading || document.hidden) return
      loading = true
      try {
        const result = await request<{ entries: TrajectoryContextEntry[] }>(`/api/trajectory?${query}`)
        if (!active) return
        const element = log.value
        const atBottom = !element || !entries.value?.length || element.scrollHeight - element.scrollTop - element.clientHeight < 48
        entries.value = result.entries
        error.value = ''
        await nextTick()
        if (active && atBottom && log.value) log.value.scrollTop = log.value.scrollHeight
      } catch (cause) {
        if (active) error.value = errorText(cause)
      } finally { loading = false }
    }

    void load()
    const timer = setInterval(load, 4000)
    onCleanup(() => { active = false; clearInterval(timer) })
  })

  return { entries, error }
}
