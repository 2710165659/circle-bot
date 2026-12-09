<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import NavIcon from '../components/NavIcon.vue'
import { errorText } from '../api/request.js'
import { labelConversation } from '../api/settings.js'
import ContactAvatar from '../components/groups/ContactAvatar.vue'
import ChatMessage from '../components/history/ChatMessage.vue'
import HistoryTrajectory from '../components/history/HistoryTrajectory.vue'
import { useConversationHistory } from '../composables/useConversationHistory.js'
import { useActiveTrajectory } from '../composables/useActiveTrajectory.js'

const trajectory = ref(false)
const contactKind = ref<'group' | 'private'>('group')
const editingContact = ref<ConversationContact>()
const remarkValue = ref('')
const remarkBusy = ref(false)
const remarkError = ref('')
const { contacts, selected, messages, contactsError, messageError, loading, log, before, paging, earlier } = useConversationHistory(trajectory)
const { entries, error: trajectoryError } = useActiveTrajectory(selected, trajectory, log)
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
      <div v-if="contacts.length" class="flex gap-2 px-3 pt-3">
        <button v-for="option in [{ kind: 'group', label: '群聊' }, { kind: 'private', label: '私聊' }] as const" :key="option.kind" type="button" class="btn btn-sm rounded-full" :class="contactKind === option.kind ? 'btn-primary' : 'btn-ghost'" :aria-pressed="contactKind === option.kind" @click="contactKind = option.kind">{{ option.label }}</button>
      </div>
      <ul v-if="contacts.length" class="min-h-0 flex-1 overflow-y-auto p-2">
        <li v-for="contact in contacts.filter(item => item.kind === contactKind)" :key="`${contact.kind}:${contact.id}`">
          <button type="button" class="chat-contact" :aria-pressed="selected?.kind === contact.kind && selected.id === contact.id" @click="selected = contact" @dblclick.stop="openRemark(contact)">
            <ContactAvatar :contact="{ ...contact, name: displayName(contact) }" />
            <span class="min-w-0">
              <strong class="block truncate text-sm" :title="displayName(contact)">{{ displayName(contact) }}</strong>
              <span v-if="contact.fallbackName && contact.kind === 'group' && contact.lastSender && contact.lastSender !== '未提供昵称' && !/^[\da-f]{32,}$/i.test(contact.lastSender)" class="block truncate text-xs text-base-content/70">最近发言：{{ contact.lastSender }}</span>
              <span class="flex flex-wrap gap-x-2 text-xs text-base-content/65">
                <span v-if="!contact.fallbackName">{{ contact.kind === 'group' ? '群聊' : '私聊' }}</span>
                <time v-if="contact.timestamp" :datetime="contact.timestamp">{{ time(contact) }}</time>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </aside>
    <div class="chat-main" :class="{ 'chat-main-trajectory': trajectory }">
      <template v-if="selected">
        <div class="border-b border-base-300 bg-base-100 px-3 py-2 sm:hidden">
          <button type="button" class="btn btn-ghost btn-sm" @click="selected = undefined">返回会话列表</button>
        </div>
        <button type="button" class="history-view-toggle" :aria-label="trajectory ? '切换到 QQ 视图' : '切换到轨迹列表'" :title="trajectory ? '切换到 QQ 视图' : '切换到轨迹列表'" @click="switchView">
          <NavIcon :name="trajectory ? 'messages' : 'trajectory'" />
        </button>
        <div ref="log" class="min-h-0 flex-1 overflow-y-auto" :class="{ 'trajectory-log': trajectory }" :aria-label="trajectory ? '模型轨迹' : '消息列表'" tabindex="0">
          <template v-if="trajectory">
            <p v-if="trajectoryError" class="px-3 py-2 pr-14 text-sm text-error" role="alert">{{ trajectoryError }}</p>
            <HistoryTrajectory v-if="entries?.length" :key="`${selected.kind}:${selected.id}`" :entries="entries" :contact="selected" />
            <p v-else-if="!trajectoryError" class="p-4 pr-14 text-sm text-base-content/70" role="status">{{ entries ? '当前会话暂无模型上下文' : '正在读取模型上下文…' }}</p>
          </template>
          <div v-else class="px-3 py-4 sm:pl-6 sm:pr-14">
            <p v-if="messageError" class="mb-3 text-sm text-error" role="alert">{{ messageError }}</p>
            <div v-if="before" class="mb-4 text-center"><button type="button" class="btn btn-sm" :disabled="paging" @click="earlier">查看更早消息</button></div>
            <ul class="space-y-5"><ChatMessage v-for="message in messages" :key="message.id" :message="message" /></ul>
          </div>
        </div>
      </template>
      <p v-else class="m-auto p-5 text-sm text-base-content/70">选择一个会话查看记录</p>
    </div>
  </section>
  <dialog ref="dialog" class="modal" @cancel="remarkBusy && $event.preventDefault()">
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
.trajectory-log { container-type: inline-size; scrollbar-width: thin; scrollbar-color: #93a9c1 var(--color-base-200); }
.history-view-toggle { position: absolute; z-index: 2; inset-block-start: .5rem; inset-inline-end: .75rem; display: grid; width: 2.3rem; height: 2.3rem; place-items: center; border: 1px solid var(--color-base-300); border-radius: .55rem; background: var(--color-base-100); color: #405774; box-shadow: 0 1px 2px rgb(15 23 42 / .08); cursor: pointer; }
.history-view-toggle:hover { background: #eef4fc; color: #1e40af; }
.history-view-toggle:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
@media (width < 40rem) {
  .history-view-toggle { inset-block-start: .4rem; }
}
</style>
