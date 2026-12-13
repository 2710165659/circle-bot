export interface Tool { name: string; description?: string }
export interface McpEntry {
  id: string
  name: string
  transport: 'builtin' | 'stream_http' | 'sse'
  enabled: boolean
  tools: string[] | null
  url?: string
  hasHeaders?: boolean
  catalog?: Tool[]
}
export interface Skill { description?: string; id: string; name: string; filename: string; size: number }
