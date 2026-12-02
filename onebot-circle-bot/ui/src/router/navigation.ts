export const labels = {
  status: '状态', messages: '消息管理', ai: '模型', mcp: 'MCP', skill: 'Skill', groups: '用户组',
  prompts: '提示词', commands: '全局指令', tools: '可用工具',
}
export type Page = keyof typeof labels
export const standalone = [{ page: 'status', icon: 'status' }, { page: 'messages', icon: 'messages' }] as const
export const sections = [
  { title: 'AI 配置', icon: 'ai', pages: ['ai', 'mcp', 'skill', 'groups'] },
  { title: '个性化回复', icon: 'replies', pages: ['prompts', 'commands', 'tools'] },
] as const

export function currentPage(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(labels, hash) ? hash as Page : 'status'
}

export function sectionTitle(page: Page) {
  return sections.find(section => section.pages.some(item => item === page))?.title
}
