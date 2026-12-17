import { beijingTime } from '../../shared/beijingTime.js'

export function addResultTime(text: string, toolName?: string) {
  const time = beijingTime()
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    value = text
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return JSON.stringify({ time, result: value })
  if (toolName === 'dsh_history' && 'messages' in value && Array.isArray(value.messages)) {
    for (const message of value.messages) {
      if (typeof message?.time === 'number') message.time = beijingTime(message.time)
    }
  }
  if (toolName === 'dsh_list_sessions' && 'items' in value && Array.isArray(value.items)) {
    for (const item of value.items) {
      if (typeof item?.createdAt === 'number') item.createdAt = beijingTime(item.createdAt)
    }
  }
  return JSON.stringify({ ...value, time })
}
