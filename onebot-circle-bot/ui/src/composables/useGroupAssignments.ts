import { reactive } from 'vue'
import type { Ref } from 'vue'
import { request } from '../api/request.js'
import type { ReplySettings } from '../types/settings.js'

export function useGroupAssignments(settings: Ref<ReplySettings | undefined>, kind: 'command' | 'tool') {
  const pending = reactive(new Set<string>())
  const token = (key: string, group: string) => JSON.stringify([key, group])
  const saving = (key: string, group: string) => pending.has(token(key, group))

  async function update(key: string, groupId: string, checked: boolean) {
    if (!settings.value) return
    const requestKey = token(key, groupId)
    if (pending.has(requestKey)) return
    const rules: Record<string, string[]> = kind === 'command' ? settings.value.commands : settings.value.tools
    function apply(value: boolean) {
      const selected = new Set(rules[key] ?? [])
      if (value) selected.add(groupId)
      else selected.delete(groupId)
      rules[key] = [...selected]
    }
    const previous = rules[key]?.includes(groupId) ?? false
    pending.add(requestKey)
    apply(checked)
    try {
      await request('/api/conversations/assignment', { kind, key, groupId, checked })
    } catch {
      apply(previous)
    } finally { pending.delete(requestKey) }
  }

  return { saving, update }
}
