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
const filtered = computed(() => options.value.filter(item =>
  `${item.name} ${item.description ?? ''}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const allChecked = computed(() => filtered.value.every(option => selection.value.includes(option.id)))
function toggleAll() {
  const ids = filtered.value.map(item => item.id)
  const next = allChecked.value ? selection.value.filter(id => !ids.includes(id)) : [...new Set([...selection.value, ...ids])]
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
    <div v-if="options.length" class="flex flex-wrap items-center gap-2 text-sm">
      <input v-model="query" class="input input-sm min-w-32 flex-1" type="search" autofocus placeholder="搜索名称或描述" aria-label="搜索名称或描述">
      <span>已选 {{ selection.length }} / {{ options.length }}</span>
      <button class="btn btn-ghost btn-sm text-primary" type="button" :disabled="!filtered.length" @click="toggleAll">{{ allChecked && filtered.length ? '取消全选' : '全选' }}</button>
    </div>
    <div v-if="filtered.length" class="option-list">
      <label v-for="item in filtered" :key="item.id">
        <input v-if="field === 'tools'" v-model="draft.tools" type="checkbox" class="checkbox checkbox-primary checkbox-sm" :value="item.id">
        <input v-else v-model="draft.skills" type="checkbox" class="checkbox checkbox-primary checkbox-sm" :value="item.id">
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
.option-list { max-height: 46dvh; overflow: auto; border-radius: .65rem; border: 1px solid var(--color-base-300); overscroll-behavior: contain; }
.option-list label { display: flex; align-items: baseline; font-size: .875rem; gap: .8rem; padding: .85rem 1rem; cursor: pointer; }
.option-list label + label { border-top: 1px solid #e7edf5; }
.option-list label:hover { background: var(--color-base-200); }
.option-list label:has(:checked) { background: #f0f5ff; }
.option-list input { align-self: flex-start; flex: none; }
</style>
