export const labels = {
  status: '状态', messages: '对话记录', ai: '模型', mcp: 'MCP', skill: 'Skill', bots: '会话配置', memories: '记忆', tasks: '定时任务', schedules: '定时消息',
}
export type Page = keyof typeof labels
export const navigation = [
  { title: labels.status, icon: 'status', pages: ['status'] },
  { title: labels.messages, icon: 'messages', pages: ['messages'] },
  { title: 'AI 配置', icon: 'ai', pages: ['ai', 'mcp', 'skill'] },
  { title: labels.bots, icon: 'replies', pages: ['bots'] },
  { title: '会话数据', icon: 'memory', pages: ['memories', 'tasks', 'schedules'] },
] as const

export function currentPage(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(labels, hash) ? hash as Page : 'status'
}
