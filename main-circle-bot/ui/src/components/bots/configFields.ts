import type { BotEntry } from '../../../../server/custom-agent/BotConfig.js'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import { defaultMessageTrigger, messageTriggerOptions } from '../../../../shared/MessageTrigger.js'
import type { Tool, Skill } from '../../types/settings.js'
import { configId } from '../../utils/configId.js'

export interface ConfigCatalog {
  entries: BotEntry[]
  models: { id: string; name: string; model: string }[]
  tools: (Tool & { id: string; serviceId: string; serviceName: string; actions?: { id: string; label: string }[] })[]
  contacts: ConversationContact[]
  skills: Skill[]
}

export const fieldNames = {
  create: '添加会话配置', name: '配置名称', contacts: '生效会话', model: '回复模型', trigger: '触发时机',
  prompt: '基础提示词', tools: '可用工具', skills: '启用 Skill', commands: '全局命令', remove: '删除配置',
}
export type ConfigField = keyof typeof fieldNames

export function permissionKeys(item: { id: string; actions?: { id: string }[] }) {
  return item.actions?.map(action => action.id) ?? [item.id]
}

export function newConfig(catalog: ConfigCatalog): BotEntry {
  return {
    id: configId(), name: '', enabled: false, builtin: false, kind: 'custom',
    groups: [], people: [], prompt: '', modelId: catalog.models[0]?.id ?? null,
    tools: catalog.tools.filter(tool => /^mcp:(qq|memory|tasks)\//.test(tool.id)).flatMap(permissionKeys),
    skills: [], commands: [], trigger: defaultMessageTrigger(),
  }
}

export function configFields(entry: BotEntry, catalog: ConfigCatalog) {
  const model = catalog.models.find(model => model.id === entry.modelId)
  const trigger = messageTriggerOptions.find(option => option.value === entry.trigger.mode)?.label
  const summaries = {
    model: model?.name || model?.model || '未选择',
    trigger: trigger ?? '未设置',
    prompt: entry.prompt.trim() || '使用会话默认值',
    tools: `${catalog.tools.filter(tool => permissionKeys(tool).some(id => entry.tools.includes(id))).length} 项`,
    skills: entry.skills.length ? entry.skills.map(id => catalog.skills.find(skill => skill.id === id)?.name).join('、') : '未启用',
    commands: entry.commands.map(command => `/${command}`).join('  ') || '未启用',
  }
  return (Object.keys(summaries) as (keyof typeof summaries)[]).map(key => ({ key, label: fieldNames[key], value: summaries[key] }))
}

export function assignConfig(entries: BotEntry[], draft: BotEntry) {
  const next = entries.map(entry => {
    if (entry.id === draft.id) return draft
    if (entry.builtin) return entry
    return {
      ...entry,
      groups: entry.groups.filter(id => !draft.groups.includes(id)),
      people: entry.people.filter(id => !draft.people.includes(id)),
    }
  })
  if (!entries.some(entry => entry.id === draft.id)) next.push(draft)
  return next
}
