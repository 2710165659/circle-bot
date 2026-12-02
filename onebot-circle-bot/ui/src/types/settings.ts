export interface UserGroup { id: string; name: string; groups: string[]; people: string[] }
export type Command = 'new' | 'compact'
export interface ReplySettings {
  groups: UserGroup[]
  prompts: Record<string, string | null>
  commands: Record<Command, string[]>
  tools: Record<string, string[]>
}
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
export interface Skill { id: string; name: string; filename: string; size: number }
