import { onMounted, ref } from 'vue'
import { errorText } from '../api/request.js'
import { replySettings, saveReplySettings } from '../api/settings.js'
import type { ReplySettingsPatch } from '../api/settings.js'
import type { ReplySettings } from '../types/settings.js'

export function useReplySettings() {
  const settings = ref<ReplySettings>()
  const error = ref('')
  const busy = ref(false)

  onMounted(async () => {
    try { settings.value = await replySettings() }
    catch (cause) { error.value = errorText(cause) }
  })

  async function save(changes: ReplySettingsPatch) {
    busy.value = true
    error.value = ''
    try {
      settings.value = await saveReplySettings(changes)
      return true
    } catch (cause) {
      error.value = errorText(cause)
      return false
    } finally { busy.value = false }
  }

  return { settings, error, busy, save }
}
