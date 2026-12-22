<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import NavIcon from '../components/NavIcon.vue'
import { errorText } from '../api/request.js'
import { labelConversation } from '../api/settings.js'
import ContactAvatar from '../components/groups/ContactAvatar.vue'
import ChatMessage from '../components/history/ChatMessage.vue'
import ContextInspector from '../components/history/ContextInspector.vue'
import { useConversationHistory } from '../composables/useConversationHistory.js'
import { useActiveTrajectory } from '../composables/useActiveTrajectory.js'

const trajectory = ref(false)
const contactKind = ref<'group' | 'private'>('group')
const editingContact = ref<ConversationContact>()
const remarkValue = ref('')
const remarkBusy = ref(false)
const remarkError = ref('')
const { contacts, selected, messages, contactsError, messageError, loading, log, before, paging, earlier } = useConversationHistory(trajectory)
const { page, mode, error: trajectoryError, paging: contextPaging, onScroll, earlier: earlierContext } = useActiveTrajectory(selected, trajectory, log)
const search = ref('')
const filtered = computed(() => contacts.value.filter(contact => contact.kind === contactKind.value &&
  [contact.name, contact.remark, contact.id, contact.lastSender].some(value => value?.toLowerCase().includes(search.value.trim().toLowerCase()))))
watch(loading, pending => {
  if (pending || !contacts.value.length) return
  contactKind.value = contacts.value[0].kind
  if (matchMedia('(min-width: 640px)').matches) selected.value = contacts.value[0]
})
function chooseKind(kind: 'group' | 'private') {
  if (contactKind.value === kind) return
  contactKind.value = kind
  search.value = ''
  selected.value = matchMedia('(min-width: 640px)').matches ? filtered.value[0] : undefined
}
let chatScroll: { kind: string; id: string; top?: number } | undefined
const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
function startRemark(contact: ConversationContact) { editingContact.value = contact; remarkValue.value = contact.remark ?? ''; remarkError.value = '' }
async function saveRemark() {
  const contact = editingContact.value
  if (!contact || remarkBusy.value) return
  remarkBusy.value = true
  try {
    const result = await labelConversation(contact.kind, contact.id, remarkValue.value.trim())
    const updated = result.contacts.find(item => item.kind === contact.kind && item.id === contact.id)
    if (updated) {
      const index = contacts.value.findIndex(item => item.kind === contact.kind && item.id === contact.id)
      if (index >= 0) contacts.value[index] = updated
      if (selected.value?.kind === contact.kind && selected.value.id === contact.id) selected.value = updated
    }
    dialog.value?.close()
  } catch (cause) { remarkError.value = errorText(cause) }
  finally { remarkBusy.value = false }
}
const dialog = ref<HTMLDialogElement>()
function openRemark(contact: ConversationContact) {
  startRemark(contact)
  dialog.value?.showModal()
}
function time(contact: ConversationContact) {
  const stamp = Date.parse(contact.timestamp ?? '')
  return Number.isFinite(stamp) ? date.format(stamp) : ''
}
function displayName(contact: ConversationContact) { return contact.remark || contact.name }

async function switchView() {
  const element = log.value
  const contact = selected.value
  if (!element || !contact) return
  if (!trajectory.value) {
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48
    chatScroll = { kind: contact.kind, id: contact.id, top: atBottom ? undefined : element.scrollTop }
  }
  trajectory.value = !trajectory.value
  if (trajectory.value) return
  await nextTick()
  if (log.value !== element || trajectory.value) return
  const restore = chatScroll?.kind === contact.kind && chatScroll.id === contact.id ? chatScroll.top : undefined
  element.scrollTop = restore ?? element.scrollHeight
}
</script>

<template>
  <section class="chat-workspace" :class="{ 'chat-is-open': selected }" aria-label="会话与消息">
    <aside class="chat-sidebar" aria-label="会话列表">
      <p v-if="contactsError" class="p-4 text-sm text-error" role="alert">{{ contactsError }}</p>
      <p v-else-if="!contacts.length" class="p-5 text-sm text-base-content/70">{{ loading ? '正在加载会话…' : '暂无会话记录' }}</p>
      <div v-if="contacts.length" class="grid gap-3 border-b border-base-300 p-3">
        <div class="segmented">
          <button v-for="option in [{ kind: 'group', label: '群聊' }, { kind: 'private', label: '私聊' }] as const" :key="option.kind" :aria-pressed="contactKind === option.kind" @click="chooseKind(option.kind)">{{ option.label }}</button>
        </div>
        <label class="input input-sm w-full border-0 bg-base-200"><NavIcon name="search" class="size-4 text-base-content/55" /><input v-model="search" type="search" aria-label="搜索会话" placeholder="搜索会话"></label>
      </div>
      <p v-if="contacts.length && !filtered.length" class="p-4 text-sm text-base-content/60">{{ search ? '没有匹配项' : '暂无会话' }}</p>
      <ul v-if="contacts.length" class="min-h-0 flex-1 overflow-y-auto p-2">
        <li v-for="contact in filtered" :key="`${contact.kind}:${contact.id}`">
          <button type="button" class="chat-contact" :aria-pressed="selected?.kind === contact.kind && selected.id === contact.id" @click="selected = contact" @dblclick.stop="openRemark(contact)">
            <ContactAvatar :contact="{ ...contact, name: displayName(contact) }" />
            <span class="min-w-0">
              <strong class="block truncate text-sm" :title="displayName(contact)">{{ displayName(contact) }}</strong>
              <span v-if="contact.fallbackName && contact.kind === 'group' && contact.lastSender && contact.lastSender !== '未提供昵称' && !/^[\da-f]{32,}$/i.test(contact.lastSender)" class="block truncate text-xs text-base-content/70">最近发言：{{ contact.lastSender }}</span>
              <span class="flex flex-wrap gap-x-2 text-xs text-base-content/65">
                <time v-if="contact.timestamp" :datetime="contact.timestamp">{{ time(contact) }}</time>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </aside>
    <div class="chat-main" :class="{ 'chat-main-trajectory': trajectory }">
      <template v-if="selected">
        <header class="chat-header">
          <button class="btn btn-square btn-ghost btn-sm sm:hidden" aria-label="返回会话列表" @click="selected = undefined"><NavIcon name="back" /></button>
          <strong class="min-w-0 truncate text-sm">{{ displayName(selected) }}</strong>
          <button class="btn btn-square btn-ghost btn-sm text-base-content/60" aria-label="编辑备注" @click="openRemark(selected)"><NavIcon name="edit" /></button>
          <div class="segmented ml-auto">
            <button :aria-pressed="!trajectory" @click="trajectory && switchView()">QQ 消息</button>
            <button :aria-pressed="trajectory" @click="!trajectory && switchView()">模型上下文</button>
          </div>
        </header>
        <div ref="log" @scroll="onScroll" class="min-h-0 flex-1 overflow-y-auto" :class="{ 'trajectory-log': trajectory }" :aria-label="trajectory ? '模型上下文' : '消息列表'" tabindex="0">
          <template v-if="trajectory">
            <p v-if="trajectoryError" class="px-3 py-2 pr-14 text-sm text-error" role="alert">{{ trajectoryError }}</p>
            <ContextInspector v-if="page?.total" v-model="mode" :key="page.contextId" :page="page" :contact="selected" :paging="contextPaging" @earlier="earlierContext" />
            <p v-else-if="!trajectoryError" class="p-4 pr-14 text-sm text-base-content/70" role="status">{{ page ? '当前会话暂无模型上下文' : '正在读取模型上下文…' }}</p>
          </template>
          <div v-else class="p-4 sm:p-6">
            <p v-if="messageError" class="mb-3 text-sm text-error" role="alert">{{ messageError }}</p>
            <div v-if="before" class="mb-4 text-center"><button type="button" class="btn btn-sm" :disabled="paging" @click="earlier">查看更早消息</button></div>
            <ul class="space-y-5"><ChatMessage v-for="message in messages" :key="message.id" :message="message" /></ul>
          </div>
        </div>
      </template>
      <p v-else class="m-auto p-5 text-sm text-base-content/70">选择一个会话查看记录</p>
    </div>
  </section>
  <dialog ref="dialog" class="modal" aria-label="会话备注" @cancel="remarkBusy && $event.preventDefault()">
    <form v-if="editingContact" class="modal-box max-w-md" @submit.prevent="saveRemark">
      <h2 class="text-lg font-semibold">会话备注</h2>
      <p class="mt-1 truncate text-sm text-base-content/65">{{ editingContact.name }}</p>
      <label class="field-label mt-4">备注<input v-model.trim="remarkValue" class="input w-full" maxlength="100" placeholder="输入备注名称" autofocus></label>
      <p v-if="remarkError" class="mt-2 text-sm text-error" role="alert">{{ remarkError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="remarkBusy" @click="dialog?.close()">取消</button><button type="submit" class="btn btn-primary" :disabled="remarkBusy">保存</button></div>
    </form>
  </dialog>
</template>

<style scoped>
.chat-main { position: relative; }
.chat-main-trajectory { background: var(--color-base-100); }
.trajectory-log { overflow-anchor: none; container-type: inline-size; scrollbar-width: thin; scrollbar-color: #93a9c1 var(--color-base-200); }
.chat-header { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; padding: .85rem 1.25rem; border-bottom: 1px solid var(--color-base-300); background: white; }
.chat-header strong { max-width: 50%; }
@media (width < 40rem) {
  .chat-header { padding: .65rem; gap: .25rem; }
  .chat-header .segmented { flex-basis: 100%; }
  .chat-header strong { max-width: calc(100% - 5rem); }
}
</style>
