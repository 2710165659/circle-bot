import type { MCPEntry } from '../mcps/qqbot-mcp-bridge/MCPConfig.js'

export function dshConnection(entries: MCPEntry[], entry?: MCPEntry) {
  const builtin = entry?.id === 'dsh' && entry.transport === 'builtin'
  if (builtin) entry = undefined
  const known = entry ?? entries.find(item => item.enabled && item.catalog?.some(tool => tool.name === 'dsh_send'))
  const url = entry?.url ?? (process.env.DSH_PORT ? `http://127.0.0.1:${process.env.DSH_PORT}` : process.env.CIRCLE_DSH_URL) ?? known?.url
  if (!url) return undefined
  const base = new URL(url)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid DSH URL.')
  const token = process.env.CIRCLE_DSH_API_TOKEN
  return { base, headers: entry?.headers ?? (token ? { Authorization: `Bearer ${token}` } : known?.headers ?? {}) }
}
