<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { contactDisplayName, type ConversationContact } from '../../../shared/ConversationContact.js'
import type { Memory, ModelTask } from '../../../shared/conversationData.js'
import { errorText, request } from '../api/request.js'
import SettingsPage from '../components/SettingsPage.vue'
import NavIcon from '../components/NavIcon.vue'

const props = defineProps<{ page: 'memories' | 'tasks' }>()
const tasksPage = props.page === 'tasks'
const contacts = ref<ConversationContact[]>([])
const memories = ref<Memory[]>([])
const tasks = ref<ModelTask[]>([])
const selected = ref('')
const status = ref('')
const error = ref('')
const loading = ref(true)
const states = { pending: '待执行', running: '执行中', completed: '已执行', failed: '失败' }
const filtered = computed(() => tasks.value.filter(task => !status.value || task.status === status.value))
const key = (kind: string, target: string) => new URLSearchParams({ kind, target }).toString()
const names = computed(() => new Map(contacts.value.map(contact => [key(contact.kind, contact.id),
  (contact.kind === 'group' ? '群聊 · ' : '私聊 · ') + contactDisplayName(contact)])))
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' })
let revision = 0
let timer: ReturnType<typeof setInterval>

async function load(refreshContacts = false) {
  const current = ++revision
  try {
    if (refreshContacts) {
      const result = await request<{ contacts: ConversationContact[] }>('/api/conversation-contacts')
      if (current !== revision) return
      contacts.value = result.contacts
      if (!names.value.has(selected.value)) {
        const next = tasksPage ? '' : names.value.keys().next().value ?? ''
        if (next !== selected.value) {
          selected.value = next
          return
        }
      }
    }
    if (tasksPage) {
      const result = await request<ModelTask[]>('/api/model-tasks?' + selected.value)
      if (current === revision) tasks.value = result
    } else if (selected.value) {
      const result = await request<Memory[]>('/api/memories?' + selected.value)
      if (current === revision) memories.value = result
    }
    if (current === revision) error.value = ''
  } catch (cause) {
    if (current === revision) error.value = errorText(cause)
  } finally {
    if (current === revision) loading.value = false
  }
}
watch(selected, () => {
  memories.value = []
  tasks.value = []
  loading.value = true
  void load()
})
onMounted(() => {
  void load(true)
  timer = setInterval(() => { if (!document.hidden && !loading.value) void load() }, 5000)
})
onUnmounted(() => { revision++; clearInterval(timer) })
</script>

<template>
  <Teleport to="#page-actions">
    <button class="btn btn-ghost btn-sm btn-square" aria-label="刷新列表" :disabled="loading" @click="load(true)"><NavIcon name="refresh" /></button>
  </Teleport>
  <SettingsPage :error="error" :loading="loading">
    <div v-if="contacts.length || tasksPage" class="flex min-w-0 flex-wrap items-center gap-3">
      <select v-model="selected" class="select w-full min-w-0 max-w-full sm:w-80" aria-label="选择会话">
        <option v-if="tasksPage" value="">全部会话</option>
        <option v-for="[id, name] in names" :key="id" :value="id">{{ name }}</option>
      </select>
      <select v-if="tasksPage" v-model="status" class="select w-32" aria-label="任务状态">
        <option value="">全部状态</option>
        <option v-for="(label, value) in states" :key="value" :value="value">{{ label }}</option>
      </select>
      <h2 v-else class="text-sm font-medium">会话记忆 · {{ memories.length }}</h2>
    </div>
    <ul v-if="!loading && !error" class="surface-panel divide-y divide-base-300">
      <li v-for="task in filtered" :key="task.id" class="grid gap-2 p-5 wrap-anywhere">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge badge-soft" :class="{ 'badge-success': task.status === 'completed', 'badge-error': task.status === 'failed', 'badge-primary': task.status === 'running' }">{{ states[task.status] }}</span>
          <span>{{ names.get(key(task.kind, task.target)) ?? task.target }}</span>
        </div>
        <p class="whitespace-pre-wrap">{{ task.prompt }}</p>
        <div class="flex flex-wrap gap-x-6 text-xs text-base-content/70">
          <span>计划时间 {{ date.format(task.dueAt) }}</span><span v-if="task.finishedAt">结束时间 {{ date.format(task.finishedAt) }}</span>
        </div>
        <p v-if="task.error" class="text-sm text-error">{{ task.error }}</p>
      </li>
      <li v-for="memory in memories" :key="memory.id" class="grid gap-2 p-5">
        <p class="whitespace-pre-wrap wrap-anywhere">{{ memory.content }}</p>
        <span class="text-xs text-base-content/70">更新于 {{ date.format(memory.updatedAt) }}</span>
      </li>
      <li v-if="!filtered.length && !memories.length" class="p-6 text-sm text-base-content/70">{{ tasksPage ? '暂无符合条件的定时任务' : contacts.length ? '此会话暂无记忆' : '暂无会话' }}</li>
    </ul>
  </SettingsPage>
</template>
