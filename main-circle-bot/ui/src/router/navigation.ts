export const labels = {
  status: '状态', messages: '对话记录', ai: '模型', mcp: 'MCP', skill: 'Skill', bots: 'BOT 配置',
}
export type Page = keyof typeof labels
export const navigation = [
  { page: 'status', icon: 'status' },
  { page: 'messages', icon: 'messages' },
  { title: 'AI 配置', icon: 'ai', pages: ['ai', 'mcp', 'skill'] },
  { page: 'bots', icon: 'replies' },
] as const

export function currentPage(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(labels, hash) ? hash as Page : 'status'
}

export function sectionTitle(page: Page) {
  for (const item of navigation) if ('pages' in item && item.pages.some(child => child === page)) return item.title
}
