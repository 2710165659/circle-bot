<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BotEntry } from '../../../../server/custom-agent/BotConfig.js'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import { defaultPrompts } from '../../../../shared/defaultPrompts.js'
import ConversationPicker from '../groups/ConversationPicker.vue'
import MessageTriggerFields from './MessageTriggerFields.vue'
import type { ConfigCatalog, ConfigField } from './configFields.js'

const props = defineProps<{ field: ConfigField; catalog: ConfigCatalog; busy: boolean }>()
const draft = defineModel<BotEntry>({ required: true })
const query = ref('')
const commands = { stop: '停止任务并保留上下文', new: '开启新对话', compact: '压缩对话' }
const selection = computed(() => props.field === 'skills' ? draft.value.skills : draft.value.tools)
const options = computed(() => props.field === 'skills' ? props.catalog.skills : props.catalog.tools)
const filtered = computed(() => options.value.filter(item => {
  const service = 'serviceName' in item ? item.serviceName : ''
  return `${service} ${item.name} ${item.description ?? ''}`.toLowerCase().includes(query.value.trim().toLowerCase())
}))
const groups = computed(() => {
  const byService = new Map<string, ConfigCatalog['tools']>()
  for (const tool of filtered.value) {
    if (!('serviceId' in tool)) continue
    const group = byService.get(tool.serviceId) ?? []
    group.push(tool)
    byService.set(tool.serviceId, group)
  }
  return Array.from(byService, ([id, tools]) => ({ id, name: tools[0].serviceName, tools, count: countSelected(tools) }))
})
function countSelected(items: { id: string }[]) {
  return items.filter(item => selection.value.includes(item.id)).length
}
function toggleAll(items: { id: string }[]) {
  const ids = items.map(item => item.id)
  const next = countSelected(items) === items.length ? selection.value.filter(id => !ids.includes(id)) : [...new Set([...selection.value, ...ids])]
  if (props.field === 'skills') draft.value.skills = next
  else draft.value.tools = next
}
function targets(contact: ConversationContact, entry = draft.value) {
  return contact.kind === 'group' ? entry.groups : entry.people
}
function assignedTo(contact: ConversationContact) {
  const owner = props.catalog.entries.find(entry => targets(contact, entry).includes(contact.id))
  return owner && owner.id !== draft.value.id ? `当前属于「${owner.name}」，勾选后移入` : ''
}
function toggle(contact: ConversationContact) {
  const list = targets(contact)
  const index = list.indexOf(contact.id)
  if (index === -1) list.push(contact.id)
  else list.splice(index, 1)
}
</script>

<template>
  <label v-if="field === 'name' || field === 'create'" class="field-label">
    <span v-if="field === 'create'">配置名称</span>
    <input v-model.trim="draft.name" class="input w-full" aria-label="配置名称" placeholder="输入配置名称" required maxlength="100" autofocus>
  </label>
  <template v-if="field === 'model' || field === 'create'">
    <label v-if="catalog.models.length" class="field-label">
      <span v-if="field === 'create'">回复模型</span>
      <select v-model="draft.modelId" class="select w-full" aria-label="回复模型" :required="draft.enabled">
        <option :disabled="draft.enabled" :value="null">{{ draft.enabled ? '选择模型' : '暂不选择' }}</option>
        <option v-for="model in catalog.models" :key="model.id" :value="model.id">{{ model.name && model.name !== model.model ? `${model.name} · ${model.model}` : model.model }}</option>
      </select>
    </label>
    <p v-else>请先在模型页添加回复模型。</p>
    <p v-if="field === 'create'" class="text-sm text-base-content/70">新配置默认停用，选择生效会话后可手动启用。</p>
  </template>
  <MessageTriggerFields v-else-if="field === 'trigger'" v-model="draft.trigger" />
  <template v-else-if="field === 'prompt'">
    <textarea v-model="draft.prompt" class="textarea min-h-60 w-full text-sm leading-7" aria-label="提示词" autofocus rows="12" maxlength="32000"></textarea>
    <div class="flex flex-wrap items-center gap-2">
      <button v-for="kind in (draft.kind === 'custom' ? ['group', 'private'] as const : [draft.kind])" :key="kind" class="btn btn-sm btn-ghost" type="button" @click="draft.prompt = defaultPrompts[kind]">恢复{{ kind === 'group' ? '群聊' : '私聊' }}默认值</button>
      <span class="ml-auto text-xs text-base-content/60">{{ draft.prompt.length }} / 32000</span>
    </div>
  </template>
  <ConversationPicker v-else-if="field === 'contacts'" :contacts="catalog.contacts" :busy="busy" :selected="contact => targets(contact).includes(contact.id)" :group-name="assignedTo" @toggle="toggle" />
  <template v-else-if="field === 'tools' || field === 'skills'">
    <p v-if="field === 'skills'" class="text-sm text-base-content/70">选中的 Skill 挂载到对应会话的 DSH 工作区，通过 DSH 工具调用。</p>
    <div v-if="options.length" class="option-search flex flex-wrap items-center gap-2 text-sm">
      <input v-model="query" class="input input-sm min-w-32 flex-1" type="search" autofocus placeholder="搜索名称或描述" aria-label="搜索名称或描述">
      <span>已选 {{ countSelected(options) }} / {{ options.length }}</span>
      <button class="btn btn-ghost btn-sm text-primary" type="button" :disabled="!filtered.length" @click="toggleAll(filtered)">{{ countSelected(filtered) === filtered.length && filtered.length ? '取消全选' : '全选' }}</button>
    </div>
    <div v-if="groups.length" class="tool-groups">
      <article v-for="group in groups" :key="group.id" class="mcp-card">
        <header class="mcp-group-header">
          <label class="flex cursor-pointer items-center gap-2 text-sm font-semibold wrap-anywhere">
            <input type="checkbox" class="checkbox checkbox-primary checkbox-sm shrink-0" :checked="group.count === group.tools.length" :indeterminate="group.count > 0 && group.count < group.tools.length" :aria-label="`全选${group.name}`" @change="toggleAll(group.tools)">
            {{ group.name }}
          </label>
          <span class="text-xs text-base-content/65">{{ group.count }} / {{ group.tools.length }}</span>
        </header>
        <div class="mcp-group-tools">
          <label v-for="tool in group.tools" :key="tool.id" class="tool-option">
            <input v-model="draft.tools" type="checkbox" class="checkbox checkbox-primary checkbox-sm shrink-0" :value="tool.id">
            <span class="min-w-0 wrap-anywhere">
              <code class="text-sm font-semibold">{{ tool.name }}</code>
              <span class="mt-1 block text-xs leading-5 text-base-content/65">{{ tool.description }}</span>
            </span>
          </label>
        </div>
      </article>
    </div>
    <div v-else-if="filtered.length" class="option-list">
      <label v-for="item in filtered" :key="item.id">
        <input v-model="draft.skills" type="checkbox" class="checkbox checkbox-primary checkbox-sm" :value="item.id">
        <span class="min-w-0 wrap-anywhere"><strong>{{ item.name }}</strong><span class="mt-1 block text-xs leading-5 text-base-content/65">{{ item.description }}</span></span>
      </label>
    </div>
    <p v-else class="text-sm text-base-content/70">{{ query ? '没有匹配项' : field === 'skills' ? '请先在 Skill 库上传文件。' : '暂无可用工具' }}</p>
  </template>
  <template v-else-if="field === 'commands'">
    <p class="text-sm text-base-content/70">群聊中需要 @ 机器人才会执行命令。</p>
    <div class="option-list">
      <label v-for="(description, command) in commands" :key="command">
        <input v-model="draft.commands" class="checkbox checkbox-primary checkbox-sm" type="checkbox" :value="command">
        <code class="w-20">/{{ command }}</code>{{ description }}
      </label>
    </div>
  </template>
  <p v-else-if="field === 'remove'">删除「{{ draft.name }}」后，关联会话将使用对应的兜底配置。</p>
</template>

<style scoped>
.tool-groups { display: grid; grid-auto-rows: max-content; min-width: 0; gap: .8rem; max-height: min(53dvh, max(10rem, 85dvh - 16rem)); overflow-y: auto; overscroll-behavior: contain; container-type: inline-size; }
.tool-groups .mcp-group-header { gap: .5rem; padding: 1rem; background: #f6f9ff; }
.tool-groups .mcp-group-tools { gap: .5rem; padding: .5rem; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tool-option { display: flex; align-items: baseline; gap: .65rem; padding: .6rem; border-radius: var(--radius-field); cursor: pointer; }
.tool-option input { align-self: flex-start; margin-top: .15rem; }
.tool-option:hover { background: var(--color-base-200); }
.tool-option:has(:checked) { background: #f0f5ff; }
@container (width < 46rem) { .tool-groups .mcp-group-tools { grid-template-columns: minmax(0, 1fr); } }
@media (width < 380px) {
  .option-search input { flex-basis: 100%; }
  .option-search button { margin-left: auto; }
}
.option-list { max-height: 46dvh; overflow: auto; border-radius: .65rem; border: 1px solid var(--color-base-300); overscroll-behavior: contain; }
.option-list label { display: flex; align-items: baseline; font-size: .875rem; gap: .8rem; padding: .85rem 1rem; cursor: pointer; }
.option-list label + label { border-top: 1px solid #e7edf5; }
.option-list label:hover { background: var(--color-base-200); }
.option-list label:has(:checked) { background: #f0f5ff; }
.option-list input { align-self: flex-start; flex: none; }
</style>
