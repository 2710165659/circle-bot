export interface MessageTrigger {
  mode: 'all' | 'mention' | 'keyword' | 'regex'
  keywords: string
  pattern: string
}

export const messageTriggerOptions = [
  { value: 'all', label: '全部消息' },
  { value: 'mention', label: '仅@' },
  { value: 'keyword', label: '关键词' },
  { value: 'regex', label: '正则表达式' },
] as const

export function defaultMessageTrigger(): MessageTrigger {
  return { mode: 'all', keywords: '', pattern: '' }
}

export function triggerKeywords(value: string) {
  return value.split(';').map(keyword => keyword.trim()).filter(Boolean)
}

export function messageTriggerError(trigger: MessageTrigger) {
  if (trigger.mode === 'keyword' && !triggerKeywords(trigger.keywords).length) return '请填写至少一个关键词，多个关键词用 ; 分隔。'
  if (trigger.mode === 'regex') {
    if (!trigger.pattern.trim()) return '请填写正则表达式。'
    try { new RegExp(trigger.pattern) } catch { return '正则表达式无效，请检查语法。' }
  }
  return ''
}

export function matchesMessageTrigger(trigger: MessageTrigger, text: string, mentionsBot: boolean) {
  switch (trigger.mode) {
    case 'all': return true
    case 'mention': return mentionsBot
    case 'keyword': return triggerKeywords(trigger.keywords).some(keyword => text.includes(keyword))
    case 'regex':
      try { return !!trigger.pattern.trim() && new RegExp(trigger.pattern).test(text) } catch { return false }
  }
}
