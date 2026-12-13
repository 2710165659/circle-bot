<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import { contactDisplayName } from '../../../shared/ConversationContact.js'
import { defaultPrompts } from '../../../shared/defaultPrompts.js'
import { errorText, request } from '../api/request.js'
import { conversationContacts } from '../api/settings.js'
import ContactAvatar from '../components/groups/ContactAvatar.vue'
import SettingsPage from '../components/SettingsPage.vue'
import FloatingAdd from '../components/FloatingAdd.vue'
import type { BotEntry } from '../../../server/custom-agent/BotConfig.js'
import { defaultMessageTrigger, messageTriggerError, messageTriggerOptions } from '../../../shared/MessageTrigger.js'
import MessageTriggerFields from '../components/bots/MessageTriggerFields.vue'

interface ModelEntry { id: string; name: string; model: string; hasApiKey: boolean }
interface ToolEntry { id: string; name: string; description?: string }
interface SkillEntry { id: string; name: string; filename: string; description?: string }
const entries = ref<BotEntry[]>([])
const models = ref<ModelEntry[]>([])
const tools = ref<ToolEntry[]>([])
const skills = ref<SkillEntry[]>([])
const contacts = ref<ConversationContact[]>([])
const loading = ref(true)
const busy = ref(false)
const pendingToggle = ref<string>()
const error = ref('')
const localError = ref('')
const dialog = ref<HTMLDialogElement>()
const deleteDialog = ref<HTMLDialogElement>()
const draft = ref<BotEntry>()
const deleteTarget = ref<BotEntry>()
const search = ref('')
const kindFilter = ref<'group' | 'private'>('group')
const allToolsSelected = computed(() => tools.value.length > 0 && tools.value.every(tool => draft.value?.tools.includes(tool.id)))
const skillNames = (entry: BotEntry) => entry.skills.map(id => skills.value.find(skill => skill.id === id)?.name ?? id)
const visibleContacts = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return contacts.value.filter(contact => contact.kind === kindFilter.value && (!query || `${contactDisplayName(contact)} ${contact.id}`.toLocaleLowerCase().includes(query)))
})
const selectedContacts = (entry: BotEntry) => contacts.value.filter(contact => (contact.kind === 'group' ? entry.groups : entry.people).includes(contact.id))
const toolNames = (entry: BotEntry) => entry.tools.map(id => tools.value.find(tool => tool.id === id)?.name ?? id)
const shortened = (items: string[], limit: number) => items.length > limit ? `${items.slice(0, limit).join('、')} 等 ${items.length} 项` : items.join('、') || '未设置'

async function load() {
  loading.value = true
  try {
    const [result, directory, skillResult] = await Promise.all([request<{ entries: BotEntry[]; models: ModelEntry[]; tools: ToolEntry[] }>('/api/bot-config'), conversationContacts(), request<{ skills: SkillEntry[] }>('/api/skills')])
    entries.value = result.entries; models.value = result.models; tools.value = result.tools; contacts.value = directory.contacts; skills.value = skillResult.skills
  } catch (cause) { error.value = errorText(cause) }
  finally { loading.value = false }
}
onMounted(load)

function open(entry?: BotEntry) {
  draft.value = entry ? { ...entry, trigger: { ...entry.trigger }, groups: [...entry.groups], people: [...entry.people], tools: [...entry.tools], skills: [...entry.skills], commands: [...entry.commands] }
    : { id: crypto.randomUUID(), name: '', enabled: true, builtin: false, kind: 'custom', groups: [], people: [], prompt: '', modelId: models.value[0]?.id ?? null, tools: tools.value.filter(tool => tool.id.startsWith('mcp:qq/')).map(tool => tool.id), skills: [], commands: [], trigger: defaultMessageTrigger() }
  localError.value = ''; dialog.value?.showModal()
}
function isSelected(contact: ConversationContact) { return !!draft.value && (contact.kind === 'group' ? draft.value.groups : draft.value.people).includes(contact.id) }
function toggleContact(contact: ConversationContact) {
  if (!draft.value) return
  const list = contact.kind === 'group' ? draft.value.groups : draft.value.people
  const index = list.indexOf(contact.id)
  if (index >= 0) list.splice(index, 1)
  else list.push(contact.id)
}
function toggleTool(id: string) {
  if (!draft.value) return
  const index = draft.value.tools.indexOf(id)
  if (index >= 0) draft.value.tools.splice(index, 1)
  else draft.value.tools.push(id)
}
function toggleAllTools() {
  if (!draft.value) return
  draft.value.tools = allToolsSelected.value ? [] : tools.value.map(tool => tool.id)
}
function toggleCommand(command: 'new' | 'compact' | 'stop') {
  if (!draft.value) return
  const index = draft.value.commands.indexOf(command)
  if (index >= 0) draft.value.commands.splice(index, 1)
  else draft.value.commands.push(command)
}
function restorePrompt() {
  if (!draft.value) return
  draft.value.prompt = defaultPrompts[draft.value.kind === 'custom' ? kindFilter.value : draft.value.kind]
}
function askRemove(entry: BotEntry) {
  deleteTarget.value = entry
  localError.value = ''
  deleteDialog.value?.showModal()
}
async function save() {
  if (!draft.value || busy.value || pendingToggle.value) return
  localError.value = messageTriggerError(draft.value.trigger)
  if (localError.value) return
  busy.value = true; localError.value = ''
  try {
    const existing = entries.value.some(entry => entry.id === draft.value!.id)
    const next = (existing ? entries.value.map(entry => entry.id === draft.value!.id ? draft.value! : { ...entry, groups: [...entry.groups], people: [...entry.people] }) : [...entries.value, draft.value]).map(entry => {
      if (entry.id === draft.value!.id || entry.builtin) return entry
      return { ...entry, groups: entry.groups.filter(id => !draft.value!.groups.includes(id)), people: entry.people.filter(id => !draft.value!.people.includes(id)) }
    })
    const result = await request<{ entries: BotEntry[] }>('/api/bot-config', { version: 1, entries: next })
    entries.value = result.entries; dialog.value?.close()
  } catch (cause) { localError.value = errorText(cause) }
  finally { busy.value = false }
}
async function toggleEnabled(entry: BotEntry) {
  if (pendingToggle.value || busy.value) return
  pendingToggle.value = entry.id; error.value = ''
  try {
    const result = await request<{ entries: BotEntry[] }>('/api/bot-config', { version: 1, entries: entries.value.map(item => item.id === entry.id ? { ...item, enabled: !item.enabled } : item) })
    const updated = result.entries.find(item => item.id === entry.id)
    if (updated) entry.enabled = updated.enabled
  } catch (cause) { error.value = errorText(cause) }
  finally { pendingToggle.value = undefined }
}
async function remove() {
  if (!deleteTarget.value || deleteTarget.value.builtin || busy.value || pendingToggle.value) return
  busy.value = true; localError.value = ''
  try {
    const result = await request<{ entries: BotEntry[] }>('/api/bot-config', { version: 1, entries: entries.value.filter(item => item.id !== deleteTarget.value!.id) })
    entries.value = result.entries; deleteDialog.value?.close()
  } catch (cause) { localError.value = errorText(cause) }
  finally { busy.value = false }
}
function modelLabel(model: ModelEntry) { return model.name.trim() ? `${model.name}（${model.model}）` : model.model }
function modelName(id: string | null) { const item = models.value.find(model => model.id === id); return item ? modelLabel(item) : '未设置' }
</script>

<template>
  <SettingsPage :error="error" :loading="loading">
    <div class="pb-20"><div v-if="entries.length" class="bot-grid">
      <article v-for="entry in entries" :key="entry.id" class="bot-card">
        <header class="flex items-start justify-between gap-3 border-b border-base-300 p-4">
          <div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><h2 class="font-semibold">{{ entry.name }}</h2><span v-if="entry.builtin" class="badge badge-primary badge-sm">内置</span></div><p class="mt-1 text-xs text-base-content/65">{{ entry.kind === 'group' ? '兜底群聊' : entry.kind === 'private' ? '兜底私聊' : '自定义配置' }}</p></div>
          <label class="flex shrink-0 items-center gap-2 text-sm"><input type="checkbox" class="toggle toggle-primary toggle-sm" :checked="entry.enabled" :disabled="pendingToggle === entry.id || busy" :aria-label="`${entry.name}启用`" @change="toggleEnabled(entry)">{{ entry.enabled ? '启用' : '停用' }}</label>
        </header>
        <div class="space-y-3 p-4 text-sm">
          <p class="line-clamp-2"><span class="font-medium">会话</span> · {{ entry.kind !== 'custom' ? '未分配会话使用此兜底' : shortened(selectedContacts(entry).map(contactDisplayName), 4) }}</p>
          <p class="line-clamp-2"><span class="font-medium">工具</span> · {{ shortened(toolNames(entry), 4) }}</p>
          <p class="line-clamp-2"><span class="font-medium">Skill</span> · {{ shortened(skillNames(entry), 4) }}</p>
          <p class="line-clamp-3 whitespace-pre-wrap text-base-content/75"><span class="font-medium text-base-content">提示词</span> · {{ entry.prompt || '未设置' }}</p>
          <p class="truncate"><span class="font-medium">模型</span> · {{ modelName(entry.modelId) }}</p>
          <p><span class="font-medium">触发时机</span> · {{ messageTriggerOptions.find(option => option.value === entry.trigger.mode)?.label }}</p>
          <p><span class="font-medium">全局命令</span> · {{ entry.commands.length ? entry.commands.map(command => `/${command}`).join('、') : '未设置' }}</p>
        </div>
        <footer class="flex justify-end gap-2 border-t border-base-300 p-3"><button class="btn btn-sm" :disabled="busy || !!pendingToggle" @click="open(entry)">编辑</button><button v-if="!entry.builtin" class="btn btn-ghost btn-sm text-error" :disabled="busy || !!pendingToggle" @click="askRemove(entry)">删除</button></footer>
      </article>
    </div></div>
    <FloatingAdd label="添加 BOT 配置" :disabled="loading || !models.length || !!pendingToggle" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" @cancel="busy && $event.preventDefault()">
    <form v-if="draft" class="modal-box max-w-2xl" @submit.prevent="save">
      <h2 class="text-lg font-semibold">{{ entries.some(entry => entry.id === draft?.id) ? '编辑 BOT 配置' : '添加 BOT 配置' }}</h2>
      <fieldset class="mt-4 grid gap-4" :disabled="busy">
        <label v-if="!draft.builtin" class="field-label">配置名称<input v-model.trim="draft.name" class="input w-full" required maxlength="100"></label>
        <label class="field-label">回复模型<select v-model="draft.modelId" class="select w-full" required><option v-for="model in models" :key="model.id" :value="model.id">{{ modelLabel(model) }}</option></select></label>
        <MessageTriggerFields v-model="draft.trigger" />
        <label class="field-label"><span class="flex items-center justify-between">提示词<button type="button" class="btn btn-ghost btn-xs" @click="restorePrompt">恢复默认</button></span><textarea v-model="draft.prompt" class="textarea w-full" rows="5" maxlength="32000"></textarea></label>
        <section><h3 class="mb-2 font-semibold">启用 Skill</h3><p class="mb-3 text-sm text-base-content/65">已选 Skill 会在会话启动时挂载到 DSH 工作区的 skills 目录。运行 Skill 任务时，请使用上方已启用的 DSH 工具提交给 DSH 执行。</p><div v-if="skills.length" class="grid gap-2 sm:grid-cols-2"><label v-for="skill in skills" :key="skill.id" class="flex items-start gap-2 rounded-md bg-base-200/60 p-2.5 text-sm"><input v-model="draft.skills" type="checkbox" class="checkbox checkbox-primary checkbox-sm mt-0.5" :value="skill.id"><span class="min-w-0"><span class="block truncate font-medium">{{ skill.name }}</span><span class="block line-clamp-2 text-xs text-base-content/65">{{ skill.description || '未提供描述' }}</span></span></label></div><p v-else class="text-sm text-base-content/65">请先在 Skill 页面添加 Skill。</p></section>
        <section v-if="!draft.builtin"><h3 class="mb-2 font-semibold">生效会话</h3><div class="flex flex-wrap gap-2"><button v-for="option in [{ id: 'group', name: '群聊' }, { id: 'private', name: '私聊' }]" :key="option.id" type="button" class="btn btn-sm rounded-full" :class="kindFilter === option.id ? 'btn-primary' : 'btn-ghost'" @click="kindFilter = option.id as 'group' | 'private'">{{ option.name }}</button><label class="ml-auto"><input v-model="search" class="input input-sm" placeholder="搜索会话"></label></div>
          <ul class="contact-list mt-3 max-h-48 overflow-auto"><li v-for="contact in visibleContacts" :key="`${contact.kind}:${contact.id}`" class="contact-row"><label class="contact-choice"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm" :checked="isSelected(contact)" @change="toggleContact(contact)"><ContactAvatar :contact="contact"/><span class="truncate">{{ contactDisplayName(contact) }}</span></label></li></ul>
        </section>
        <details class="rounded-lg border border-base-300">
          <summary class="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 font-semibold"><span>可用工具 <span class="font-normal text-base-content/60">{{ draft.tools.length }} / {{ tools.length }}</span></span><span class="text-xs font-normal text-base-content/60">展开</span></summary>
          <div class="border-t border-base-300 p-3">
            <div class="mb-3 flex justify-end"><button type="button" class="btn btn-ghost btn-xs" :disabled="!tools.length" @click="toggleAllTools">{{ allToolsSelected ? '取消全选' : '全选' }}</button></div>
            <div class="grid gap-2 sm:grid-cols-2">
              <label v-for="tool in tools" :key="tool.id" class="flex min-w-0 items-start gap-2 rounded-md bg-base-200/60 p-2.5 text-sm hover:bg-base-200"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm mt-0.5" :checked="draft.tools.includes(tool.id)" @change="toggleTool(tool.id)"><span class="min-w-0"><span class="block truncate font-medium">{{ tool.name }}</span><span v-if="tool.description" class="mt-0.5 block line-clamp-2 text-xs leading-5 text-base-content/65">{{ tool.description }}</span></span></label>
            </div>
          </div>
        </details>
        <section><h3 class="mb-2 font-semibold">全局命令（群聊仅@生效）</h3><div class="flex flex-wrap gap-4"><label class="flex items-center gap-2"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm" :checked="draft.commands.includes('stop')" @change="toggleCommand('stop')">/stop · 停止任务，保留上下文</label><label class="flex items-center gap-2"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm" :checked="draft.commands.includes('new')" @change="toggleCommand('new')">/new · 开启新对话</label><label class="flex items-center gap-2"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm" :checked="draft.commands.includes('compact')" @change="toggleCommand('compact')">/compact · 压缩对话</label></div></section>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn btn-primary" :disabled="busy || !!pendingToggle">保存</button></div>
    </form>
  </dialog>
  <dialog ref="deleteDialog" class="modal" @cancel="busy && $event.preventDefault()">
    <div v-if="deleteTarget" class="modal-box max-w-md">
      <h2 class="text-lg font-semibold">删除 BOT 配置</h2>
      <p class="mt-3">删除「{{ deleteTarget.name }}」后，其会话将由对应的兜底配置接管。</p>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button class="btn" :disabled="busy" @click="deleteDialog?.close()">取消</button><button class="btn btn-error" :disabled="busy || !!pendingToggle" @click="remove">确认删除</button></div>
    </div>
  </dialog>
</template>

<style scoped>
.bot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 16px; }
.bot-card { min-width: 0; overflow: hidden; border: 1px solid #e7e8eb; border-radius: 12px; background: white; }
</style>
