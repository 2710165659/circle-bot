export const labels = {
  status: '状态', messages: '对话记录', ai: '模型', mcp: 'MCP', skill: 'Skill', bots: '会话配置', memories: '会话数据', tasks: '定时任务',
}
export type Page = keyof typeof labels
export const navigation = [
  { page: 'status', icon: 'status' },
  { page: 'messages', icon: 'messages' },
  { title: 'AI 配置', icon: 'ai', pages: ['ai', 'mcp', 'skill'] },
  { page: 'bots', icon: 'replies' },
  { page: 'memories', icon: 'memory' },
  { page: 'tasks', icon: 'clock' },
] as const

export function currentPage(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(labels, hash) ? hash as Page : 'status'
}
