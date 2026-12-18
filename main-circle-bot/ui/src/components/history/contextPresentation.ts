import type { TrajectoryContextEntry } from '../../../../shared/Trajectory.js'

export interface ContextSection { label: string; text: string; code?: boolean; folded?: boolean }
export interface ContextTool { name: string; description?: string; parameters?: unknown }
export interface ContextRow {
  entry: TrajectoryContextEntry
  label: string
  tone: string
  status?: string
  preview: string
  sections: ContextSection[]
  tools: ContextTool[]
  meta: string[]
}

function object(value: unknown): Record<string, any> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {} }
export function formatted(value: unknown) { return typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? '' }
function parsed(value: string) { try { return JSON.parse(value) } catch { return undefined } }

export function contextRow(entry: TrajectoryContextEntry): ContextRow {
  const message = object(entry.content)
  const blocks = Array.isArray(message.content) ? message.content.map(object) : []
  const texts = blocks.filter(block => block.type === 'text').map(block => String(block.text ?? ''))
  const text = typeof message.content === 'string' ? message.content : texts.join('\n\n')
  const data = object(parsed(text))
  const calls = blocks.filter(block => block.type === 'toolCall')
  const sections: ContextSection[] = []
  const tools = Array.isArray(message.toolsAdded) ? message.toolsAdded : []
  const meta: string[] = []
  let label = ({ user: '用户消息', assistant: '模型输出', toolResult: '工具结果', system: '系统消息' } as Record<string, string>)[entry.role] ?? entry.role
  let tone = entry.role === 'toolResult' ? 'result' : entry.role
  let status: string | undefined
  let preview = text || entry.preview
  if (entry.role === 'user' && typeof data.text === 'string') {
    preview = data.text
    sections.push({ label: '消息正文', text: data.text })
    if (data.name) meta.push(String(data.name))
    const { text: _, ...metadata } = data
    sections.push({ label: '消息信息', text: formatted(metadata), code: true, folded: true })
  } else if (entry.contextPrompt && entry.index === 0) {
    label = Array.isArray(message.toolsAdded) ? '系统提示词' : '基础提示词'
    sections.push({ label, text })
  } else if (entry.contextPrompt && Array.isArray(message.toolsAdded)) {
    label = '工具与回复规则'
    sections.push({ label, text })
  } else if (entry.role === 'system' && data.event === 'global_memory') {
    label = '全局记忆'
    preview = (data.memories ?? []).map((item: { content: string }) => item.content).join(' · ') || '暂无记忆'
    sections.push({ label, text: formatted(data), code: true })
  } else if (entry.role === 'system' && data.event === 'scheduled_task') {
    label = '定时任务'
    preview = data.prompt
    sections.push({ label, text: formatted(data), code: true })
  } else if (entry.role === 'system' && data.event === 'scheduled_message_sent') {
    label = '定时消息'
    status = '已发送'
    preview = data.text
    sections.push({ label: '发送回执', text: formatted(data), code: true })
  } else if (entry.role === 'system' && data.event) {
    label = data.event === 'tool_task_completed' ? '后台工具完成' : data.event === 'dsh_task_completed' ? 'DSH 任务完成' : '系统事件'
    const result = object(data.result)
    const error = data.status === 'error' || data.status === 'cancelled' || result.isError
    status = error ? data.status === 'cancelled' ? '已取消' : '失败' : '已完成'
    tone = error ? 'error' : 'system'
    preview = [data.toolName, data.status, data.taskId ?? data.requestId].filter(Boolean).join(' · ')
    const { instruction, result: value, messages, ...info } = data
    sections.push({ label: '任务信息', text: formatted(info), code: true })
    if (value !== undefined) sections.push({ label: '执行结果', text: formatted(value), code: true })
    if (messages !== undefined) sections.push({ label: '任务回复', text: formatted(messages), code: true })
    if (instruction) sections.push({ label: '事件说明', text: String(instruction), folded: true })
  } else {
    if (text) sections.push({ label: entry.role === 'system' ? '系统提示词' : entry.role === 'toolResult' ? '返回内容' : '模型正文', text: data && Object.keys(data).length ? formatted(data) : text, code: Object.keys(data).length > 0 })
  }
  if (calls.length) {
    label = '模型调用工具'
    tone = 'call'
    preview = calls.map(call => call.name).join('、')
    for (const call of calls) sections.push({ label: String(call.name), text: formatted(call.arguments), code: true }, { label: '调用 ID', text: String(call.id), folded: true })
  }
  const thinking = blocks.filter(block => block.type === 'thinking' && !block.redacted).map(block => block.thinking).filter(Boolean).join('\n\n')
  if (thinking) sections.unshift({ label: '模型思考', text: thinking, folded: true })
  if (entry.role === 'toolResult') {
    preview = `${message.toolName ?? ''} · ${data.status ?? (message.isError ? '执行失败' : '返回结果')}`
    status = message.isError ? /cancel|中断|取消/i.test(text) ? '已取消' : '失败' : data.status === 'running' ? '后台执行中' : '已返回'
    tone = message.isError ? 'error' : data.status === 'running' ? 'running' : 'result'
    if (message.toolCallId) meta.push(`调用 ID：${message.toolCallId}`)
  }
  if (message.stopReason === 'error' || message.stopReason === 'aborted') { tone = 'error'; status = message.stopReason === 'aborted' ? '已中断' : '失败' }
  if (message.errorMessage) sections.push({ label: '错误信息', text: String(message.errorMessage) })
  if (message.model) meta.push(String(message.model))
  if (message.usage) {
    const usage = object(message.usage)
    meta.push(`输入 ${usage.input ?? 0} · 输出 ${usage.output ?? 0} tokens`)
    sections.push({ label: 'Token 用量', text: formatted(usage), code: true, folded: true })
  }
  const images = blocks.filter(block => block.type === 'image').length
  if (images) sections.push({ label: '图片内容', text: `${images} 张图片，数据保留在原始消息中。` })
  return { entry, label, tone, status, preview: preview || '无文本正文', sections, tools, meta }
}
