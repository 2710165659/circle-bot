<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { contactDisplayName, type ConversationContact } from '../../../shared/ConversationContact.js'
import { beijingOffset, beijingTime } from '../../../shared/beijingTime.js'
import { maxMemories, maxMemoryLength, type ConversationMemory, type ModelTask, type Repeat, type ScheduledMessage } from '../../../shared/conversationData.js'
import { errorText, request } from '../api/request.js'
import { conversationContacts } from '../api/settings.js'
import PageAdd from '../components/PageAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import NavIcon from '../components/NavIcon.vue'
import SchedulePicker, { repeatLabels } from '../components/SchedulePicker.vue'

const props = defineProps<{ page: 'memories' | 'tasks' | 'schedules' }>()
const tasksPage = computed(() => props.page === 'tasks')
const schedulesPage = computed(() => props.page === 'schedules')
const appId = ref<string>()
const contacts = ref<ConversationContact[]>([])
const memories = ref<ConversationMemory[]>([])
const schedules = ref<ScheduledMessage[]>([])
const tasks = ref<ModelTask[]>([])
const selected = ref('')
const status = ref('')
const error = ref('')
const loading = ref(true)
const dialog = ref<HTMLDialogElement>()
type Draft = { appId?: string; conversation: string; deleting: boolean } & (
  { memory?: ConversationMemory; content: string }
  | { task?: ModelTask; time: string; repeat: Repeat; prompt: string }
  | { delivery?: ScheduledMessage; rescheduling?: boolean; time: string; repeat: Repeat; type: ScheduledMessage['content']['type']; value: string }
)
const draft = ref<Draft>()
const busy = ref(false)
const localError = ref('')
const taskStates = { pending: '待执行', running: '执行中', completed: '已执行', failed: '失败' }
const deliveryStates = { pending: '待发送', sending: '发送中', sent: '已发送', cancelled: '已取消', failed: '失败' }
const states = computed(() => schedulesPage.value ? deliveryStates : taskStates)
const deliveries = computed(() => schedules.value.filter(item => !status.value || item.status === status.value))
const filtered = computed(() => tasks.value.filter(task => !status.value || task.status === status.value))
const key = (kind: string, target: string) => new URLSearchParams({ kind, target }).toString()
const names = computed(() => new Map(contacts.value.map(contact => [key(contact.kind, contact.id),
  (contact.kind === 'group' ? '群聊 · ' : '私聊 · ') + contactDisplayName(contact)])))
const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'medium' })
let revision = 0
let timer: ReturnType<typeof setInterval>

async function load(refreshContacts = false) {
  const current = ++revision
  try {
    if (refreshContacts) {
      const result = await conversationContacts()
      if (current !== revision) return
      if (appId.value !== result.appId) {
        schedules.value = []
        tasks.value = []
        memories.value = []
        appId.value = result.appId
      }
      contacts.value = result.contacts
      if (selected.value && !names.value.has(selected.value)) {
        selected.value = ''
        return
      }
    }
    const params = new URLSearchParams(selected.value)
    if (appId.value) params.set('appId', appId.value)
    if (!appId.value) {
      memories.value = []
      tasks.value = []
      schedules.value = []
    } else if (schedulesPage.value) {
      const result = await request<ScheduledMessage[]>('/api/scheduled-messages?' + params)
      if (current === revision) schedules.value = result
    } else if (tasksPage.value) {
      const result = await request<ModelTask[]>('/api/model-tasks?' + params)
      if (current === revision) tasks.value = result
    } else {
      const result = await request<ConversationMemory[]>('/api/memories?' + params)
      if (current === revision) memories.value = result
    }
    if (current === revision) error.value = ''
  } catch (cause) {
    if (current === revision) error.value = errorText(cause)
  } finally {
    if (current === revision) loading.value = false
  }
}
function taskTime(timestamp: number) {
  return beijingTime(timestamp).slice(0, 19)
}

async function open(item?: ModelTask | ConversationMemory | ScheduledMessage, deleting = false) {
  const scope = { appId: appId.value, conversation: item ? key(item.kind, item.target) : selected.value, deleting }
  const schedule = { time: taskTime(Math.ceil(Date.now() / 60000) * 60000 + 5 * 60000), repeat: 'once' as const }
  if (item && 'ref' in item) {
    const { content } = item
    const rescheduling = !deleting && item.status !== 'pending'
    draft.value = {
      ...scope, delivery: rescheduling ? undefined : item, rescheduling, repeat: item.repeat,
      time: rescheduling && item.at <= Date.now() ? schedule.time : taskTime(item.at),
      type: content.type, value: content.type === 'text' ? content.text : content.source,
    }
  } else if (item && 'content' in item) {
    draft.value = { ...scope, memory: item, content: item.content }
  } else if (item) {
    draft.value = { ...scope, task: item, time: taskTime(item.dueAt), repeat: item.repeat, prompt: item.prompt }
  } else if (schedulesPage.value) {
    draft.value = { ...scope, ...schedule, type: 'text', value: '' }
  } else {
    draft.value = tasksPage.value ? { ...scope, ...schedule, prompt: '' } : { ...scope, content: '' }
  }
  localError.value = ''
  await nextTick()
  dialog.value?.showModal()
}

async function persist(entry: Draft) {
  const scope = { appId: entry.appId, ...Object.fromEntries(new URLSearchParams(entry.conversation)) }
  if ('content' in entry) {
    const version = { id: entry.memory?.id, updatedAt: entry.memory?.updatedAt }
    if (entry.deleting) return request('/api/memories/delete', { ...scope, ...version })
    if (!entry.content.trim()) throw new Error('请填写记忆内容。')
    return request('/api/memories', { ...scope, ...version, content: entry.content.trim() })
  }
  if ('type' in entry) {
    const { delivery, time, type } = entry
    const version = { ref: delivery?.ref, version: delivery?.version }
    if (entry.deleting) return request('/api/scheduled-messages/delete', { ...scope, ...version, status: delivery?.status })
    const at = delivery && time === taskTime(delivery.at) ? delivery.at : Date.parse(time + beijingOffset)
    if (!Number.isFinite(at) || at <= Date.now()) throw new Error('请选择未来的发送时间。')
    const value = entry.value.trim()
    if (!value) throw new Error(type === 'text' ? '请填写消息内容。' : '请填写文件路径或链接。')
    const message = type === 'text' ? { type, text: value } : { type, source: value }
    await request('/api/scheduled-messages', { ...scope, ...version, send_at: beijingTime(at), message, repeat: entry.repeat })
    if (status.value !== 'pending') status.value = ''
    return
  }
  const { task, time, prompt } = entry
  const version = { id: task?.id, version: task?.version }
  if (entry.deleting) return request('/api/model-tasks/delete', { ...scope, ...version, status: task?.status })
  const dueAt = task && time === taskTime(task.dueAt) ? task.dueAt : Date.parse(time + beijingOffset)
  if (!Number.isFinite(dueAt) || dueAt <= Date.now()) throw new Error('请选择未来的执行时间。')
  if (!prompt.trim()) throw new Error('请填写任务内容。')
  await request('/api/model-tasks', { ...scope, ...version, prompt: prompt.trim(), at: beijingTime(dueAt), repeat: entry.repeat })
  if (status.value !== 'pending') status.value = ''
}

async function submit() {
  if (!draft.value || busy.value) return
  const entry = draft.value
  busy.value = true
  localError.value = ''
  try {
    await persist(entry)
    dialog.value?.close()
    if (selected.value && selected.value !== entry.conversation) {
      selected.value = entry.conversation
      return
    }
    await load()
  } catch (cause) { localError.value = errorText(cause) }
  finally { busy.value = false }
}

watch([selected, () => props.page], ([, page], [, previous]) => {
  if (page !== previous) status.value = ''
  schedules.value = []
  dialog.value?.close()
  memories.value = []
  tasks.value = []
  error.value = ''
  loading.value = true
  void load(!appId.value)
})
onMounted(() => {
  void load(true)
  timer = setInterval(() => { if (!document.hidden && !loading.value && !busy.value) void load() }, 5000)
})
onUnmounted(() => { revision++; clearInterval(timer) })
</script>

<template>
  <Teleport defer to="#page-actions">
    <button class="btn btn-ghost btn-sm btn-square" aria-label="刷新列表" :disabled="loading" @click="load(true)"><NavIcon name="refresh" /></button>
  </Teleport>
  <PageAdd :label="schedulesPage ? '添加定时消息' : tasksPage ? '添加定时任务' : '添加记忆'" :disabled="!contacts.length || busy || loading || !!error || (!!selected && page === 'memories' && memories.length >= maxMemories)" @click="open()" />
  <SettingsPage :error="error" :loading="loading">
    <div class="flex min-w-0 flex-wrap items-center gap-3">
      <select v-model="selected" class="select min-w-0 flex-1 sm:max-w-80" aria-label="选择会话">
        <option value="">全部会话</option>
        <option v-for="[id, name] in names" :key="id" :value="id">{{ name }}</option>
      </select>
      <select v-if="tasksPage || schedulesPage" v-model="status" class="select w-32" :aria-label="schedulesPage ? '发送状态' : '任务状态'">
        <option value="">全部状态</option>
        <option v-for="(label, value) in states" :key="value" :value="value">{{ label }}</option>
      </select>
      <span v-else-if="!loading && !error" class="text-sm text-base-content/65">{{ memories.length }}<template v-if="selected"> / {{ maxMemories }}</template> 条</span>
    </div>
    <ul v-if="!loading && !error" class="surface-panel divide-y divide-base-300">
      <li v-for="task in filtered" :key="task.id" class="grid gap-2 p-5 wrap-anywhere">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge badge-soft max-sm:mr-auto" :class="{ 'badge-success': task.status === 'completed', 'badge-error': task.status === 'failed', 'badge-primary': task.status === 'running' }">{{ taskStates[task.status] }}</span>
          <span class="min-w-0 flex-1 max-sm:order-last max-sm:basis-full">{{ names.get(key(task.kind, task.target)) ?? task.target }}</span>
          <button v-if="task.status === 'pending'" class="btn btn-sm btn-ghost text-primary" :disabled="busy" @click="open(task)">编辑</button>
          <button v-if="task.status !== 'running'" class="btn btn-sm btn-ghost text-error" :disabled="busy" @click="open(task, true)">删除</button>
        </div>
        <p class="whitespace-pre-wrap">{{ task.prompt }}</p>
        <div class="flex flex-wrap gap-x-6 text-xs text-base-content/70">
          <span>{{ repeatLabels[task.repeat] }} · {{ task.status === 'pending' ? '下次执行' : '计划时间' }} {{ date.format(task.dueAt) }}</span>
          <span v-if="task.finishedAt">{{ task.repeat === 'once' ? '结束时间' : '上次结束' }} {{ date.format(task.finishedAt) }}</span>
        </div>
        <p v-if="task.error" class="text-sm text-error">{{ task.repeat === 'once' ? '' : '上次执行失败 · ' }}{{ task.error }}</p>
      </li>
      <li v-for="item in deliveries" :key="item.ref" class="grid min-w-0 gap-2 p-5 wrap-anywhere">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span class="badge badge-soft" :class="{ 'badge-success': item.status === 'sent', 'badge-error': item.status === 'failed', 'badge-primary': item.status === 'sending' }">{{ deliveryStates[item.status] }}</span>
          <span class="min-w-0 flex-1 max-sm:order-last max-sm:basis-full">{{ names.get(key(item.kind, item.target)) ?? item.target }}</span>
          <button v-if="item.status === 'pending'" class="btn btn-sm btn-ghost text-primary" :disabled="busy" @click="open(item)">编辑</button>
          <button v-else-if="item.status !== 'sending'" class="btn btn-sm btn-ghost text-primary" :disabled="busy" @click="open(item)">编辑为新消息</button>
          <button v-if="item.status !== 'sending'" class="btn btn-sm btn-ghost text-error" :disabled="busy" @click="open(item, true)">删除</button>
        </div>
        <p v-if="item.content.type === 'text'" class="whitespace-pre-wrap">{{ item.content.text }}</p>
        <p v-else>{{ item.content.type === 'image' ? '图片' : '文件' }} · {{ item.content.source }}</p>
        <p class="text-xs text-base-content/70">{{ repeatLabels[item.repeat] }} · {{ item.status === 'pending' ? '下次发送' : '计划发送时间' }} {{ date.format(item.at) }}</p>
        <p v-if="item.detail" class="text-sm text-error">{{ item.repeat === 'once' ? '' : '上次发送 · ' }}{{ item.detail }}</p>
      </li>
      <li v-for="memory in memories" :key="memory.id" class="grid gap-2 p-5">
        <p v-if="!selected" class="text-sm text-base-content/70 wrap-anywhere">{{ names.get(key(memory.kind, memory.target)) ?? memory.target }}</p>
        <p class="whitespace-pre-wrap wrap-anywhere">{{ memory.content }}</p>
        <div class="flex items-center gap-2">
          <span class="min-w-0 flex-1 text-xs text-base-content/70">更新于 {{ date.format(memory.updatedAt) }}</span>
          <button class="btn btn-sm btn-ghost shrink-0 text-primary" :disabled="busy" @click="open(memory)">编辑</button>
          <button class="btn btn-sm btn-ghost shrink-0 text-error" :disabled="busy" @click="open(memory, true)">删除</button>
        </div>
      </li>
      <li v-if="!filtered.length && !memories.length && !deliveries.length" class="p-6 text-sm text-base-content/70">{{ !contacts.length ? '暂无会话' : tasksPage ? '暂无符合条件的定时任务' : schedulesPage ? '暂无符合条件的定时消息' : '暂无记忆' }}</li>
    </ul>
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="editor-title" @close="draft = undefined" @cancel="busy && $event.preventDefault()">
    <form v-if="draft" class="modal-box" @submit.prevent="submit">
      <template v-if="'content' in draft">
        <h2 id="editor-title" class="mb-5 text-lg font-semibold">{{ draft.deleting ? '删除记忆' : draft.memory ? '编辑记忆' : '添加记忆' }}</h2>
        <fieldset class="grid min-w-0 gap-4" :disabled="busy">
          <p v-if="draft.memory" class="text-sm wrap-anywhere">{{ names.get(draft.conversation) ?? draft.memory.target }}</p>
          <label v-else class="field-label">所属会话
            <select v-model="draft.conversation" class="select w-full min-w-0" required>
              <option disabled value="">选择群聊或私聊</option>
              <option v-for="[id, name] in names" :key="id" :value="id">{{ name }}</option>
            </select>
          </label>
          <template v-if="draft.deleting">
            <p class="max-h-40 overflow-auto rounded-box bg-base-200 p-3 text-sm whitespace-pre-wrap wrap-anywhere">{{ draft.content }}</p>
            <p>确定删除这条记忆？</p>
          </template>
          <label v-else class="field-label">记忆内容
            <textarea v-model="draft.content" class="textarea w-full" rows="5" placeholder="例如，群聊中只在被提及时回复，回答尽量简短。" :maxlength="maxMemoryLength" autofocus required></textarea>
            <span class="text-right text-xs font-normal text-base-content/65">{{ draft.content.length }} / {{ maxMemoryLength }}</span>
          </label>
        </fieldset>
      </template>
      <fieldset v-else-if="'type' in draft" class="grid min-w-0 gap-4" :disabled="busy">
        <h2 id="editor-title" class="text-lg font-semibold">
          <template v-if="draft.rescheduling">编辑为新定时消息</template>
          <template v-else>{{ draft.deleting ? '删除定时消息' : draft.delivery ? '编辑定时消息' : '添加定时消息' }}</template>
        </h2>
        <p v-if="draft.delivery" class="text-sm wrap-anywhere">{{ names.get(draft.conversation) ?? draft.delivery.target }}</p>
        <label v-else class="field-label">发送会话
          <select v-model="draft.conversation" class="select w-full min-w-0" required>
            <option disabled value="">选择群聊或私聊</option>
            <option v-for="[id, name] in names" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <template v-if="draft.deleting">
          <p class="max-h-40 overflow-auto rounded-box bg-base-200 p-3 text-sm whitespace-pre-wrap wrap-anywhere">{{ draft.value }}</p>
          <p v-if="draft.delivery?.status !== 'pending'">确定删除这条发送记录？</p>
          <p v-else-if="draft.repeat === 'once'">确定取消发送并删除这条定时消息？</p>
          <p v-else>确定删除这条定时消息并取消后续所有发送？</p>
        </template>
        <template v-else>
          <SchedulePicker v-model:time="draft.time" v-model:repeat="draft.repeat" label="发送时间" />
          <label class="field-label">消息类型
            <select v-model="draft.type" class="select w-full">
              <option value="text">文字</option><option value="image">图片</option><option value="file">文件</option>
            </select>
          </label>
          <label v-if="draft.type === 'text'" class="field-label">消息内容
            <textarea v-model="draft.value" class="textarea w-full" rows="5" required></textarea>
          </label>
          <label v-else class="field-label">{{ draft.type === 'image' ? '图片' : '文件' }}路径或链接
            <input v-model="draft.value" class="input w-full" placeholder="会话工作区相对路径或 HTTP(S) 链接" required>
          </label>
        </template>
      </fieldset>
      <fieldset v-else class="grid min-w-0 gap-4" :disabled="busy">
        <h2 id="editor-title" class="text-lg font-semibold">{{ draft.deleting ? '删除定时任务' : draft.task ? '编辑定时任务' : '添加定时任务' }}</h2>
        <p v-if="draft.task" class="text-sm wrap-anywhere">{{ names.get(draft.conversation) ?? draft.task.target }}</p>
        <label v-else class="field-label">执行会话
          <select v-model="draft.conversation" class="select w-full min-w-0" required>
            <option disabled value="">选择群聊或私聊</option>
            <option v-for="[id, name] in names" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <template v-if="draft.deleting">
          <p class="max-h-40 overflow-auto rounded-box bg-base-200 p-3 text-sm whitespace-pre-wrap wrap-anywhere">{{ draft.prompt }}</p>
          <p v-if="draft.task?.status !== 'pending'">确定删除这条执行记录？</p>
          <p v-else-if="draft.repeat === 'once'">确定取消并删除这项任务？</p>
          <p v-else>确定删除这项任务并取消后续所有执行？</p>
        </template>
        <template v-else>
          <SchedulePicker v-model:time="draft.time" v-model:repeat="draft.repeat" label="执行时间" />
          <label class="field-label">任务内容
            <textarea v-model="draft.prompt" class="textarea w-full" rows="5" placeholder="到时唤醒模型执行的指令" maxlength="4000" required></textarea>
          </label>
        </template>
      </fieldset>
      <p v-if="localError" class="mt-3 text-sm text-error" role="alert">{{ localError }}</p>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
        <button class="btn" :class="draft.deleting ? 'btn-error' : 'btn-primary'" :disabled="busy">{{ draft.deleting ? '确认删除' : '保存' }}</button>
      </div>
    </form>
  </dialog>
</template>
