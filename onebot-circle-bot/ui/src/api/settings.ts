import { request } from './request.js'
import type { McpEntry, ReplySettings, Skill, Tool } from '../types/settings.js'
import type { ConversationContact } from '../../../shared/ConversationContact.js'

export const replySettings = () => request<ReplySettings>('/api/conversations')
export type ReplySettingsPatch = Partial<ReplySettings> & { expectedGroups?: ReplySettings['groups'] }
export const saveReplySettings = (changes: ReplySettingsPatch) => request<ReplySettings>('/api/conversations', changes)
export const conversationContacts = () => request<{ contacts: ConversationContact[] }>('/api/conversation-contacts')
export const labelConversation = (id: string, name: string) => request<{ contacts: ConversationContact[] }>('/api/conversation-contacts/label', { id, name })
export const mcpSettings = () => request<{ entries: McpEntry[] }>('/api/mcp')
export const saveMcpSettings = (entries: (McpEntry & { headers?: Record<string, string> })[]) => request<{ entries: McpEntry[] }>('/api/mcp', { entries })
export const builtInTools = () => request<{ tools: Tool[] }>('/api/mcp/tools')
export const discoverMcp = (id: string) => request<{ entries: McpEntry[] }>('/api/mcp/discover', { id })
export const listSkills = () => request<{ skills: Skill[] }>('/api/skills')
export const saveSkill = (input: { id?: string; name: string; filename?: string; content?: string }) => request<Skill>('/api/skills', input)
export const deleteSkill = (id: string) => request('/api/skills/delete', { id })
