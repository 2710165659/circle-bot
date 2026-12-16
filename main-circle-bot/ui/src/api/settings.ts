import { fetchManagement, request } from './request.js'
import type { McpEntry, Skill, Tool } from '../types/settings.js'
import type { ConversationContact, ConversationKind } from '../../../shared/ConversationContact.js'

export const conversationContacts = () => request<{ appId?: string; contacts: ConversationContact[] }>('/api/conversation-contacts')
export const labelConversation = (kind: ConversationKind, id: string, remark: string) => request<{ contacts: ConversationContact[] }>('/api/conversation-contacts/label', { kind, id, remark })
export const mcpSettings = () => request<{ entries: McpEntry[] }>('/api/mcp')
export const saveMcpSettings = (entries: (McpEntry & { headers?: Record<string, string> })[]) => request<{ entries: McpEntry[] }>('/api/mcp', { entries })
export const builtInTools = () => request<{ tools: Tool[] }>('/api/mcp/tools')
export const discoverMcp = (id: string) => request<{ entries: McpEntry[] }>('/api/mcp/discover', { id })
type DeepSeekSettings = { baseUrl: string; hasApiKey: boolean; useFetchApi: boolean }
export const deepSeekSettings = () => request<DeepSeekSettings>('/api/mcp/deepseek')
export const saveDeepSeekSettings = (baseUrl: string, apiKey: string, useFetchApi: boolean, clear = false) => request<DeepSeekSettings>('/api/mcp/deepseek', { baseUrl, apiKey, useFetchApi, clear })
export const listSkills = () => request<{ skills: Skill[] }>('/api/skills')
export const saveSkill = (input: { id?: string; name: string; filename?: string; content?: string }) => request<Skill>('/api/skills', input)
export async function downloadSkill(skill: Skill) {
  const response = await fetchManagement(`/api/skills/download?id=${encodeURIComponent(skill.id)}`)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(await response.blob())
  link.download = skill.filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
export const deleteSkill = (id: string) => request('/api/skills/delete', { id })
