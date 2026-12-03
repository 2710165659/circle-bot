<script setup lang="ts">
import { computed } from 'vue'
import type { ConversationContact } from '../../../shared/ConversationContact.js'
import ContactAvatar from '../components/groups/ContactAvatar.vue'
import ChatMessage from '../components/history/ChatMessage.vue'
import { useConversationHistory } from '../composables/useConversationHistory.js'

const kind = defineModel<'group' | 'private'>('kind', { required: true })
const { contacts, selected, messages, contactsError, messageError, loading, log, before, paging, earlier } = useConversationHistory()
const visible = computed(() => contacts.value.filter(contact => contact.kind === kind.value))
const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
function name(contact: ConversationContact) {
  return contact.fallbackName ? contact.kind === 'group' ? '未命名群聊' : '未命名私聊' : contact.name
}
function time(contact: ConversationContact) {
  const stamp = Date.parse(contact.timestamp ?? '')
  return Number.isFinite(stamp) ? date.format(stamp) : ''
}
function switchKind(value: 'group' | 'private') {
  if (kind.value === value) return
  kind.value = value
  selected.value = undefined
}
</script>

<template>
  <section class="chat-workspace" :class="{ 'chat-is-open': selected }" aria-label="会话与消息">
    <aside class="chat-sidebar" aria-label="会话列表">
      <div class="border-b border-base-300 p-3">
        <div class="tabs tabs-box" aria-label="会话类型">
          <button v-for="option in [{ value: 'group', label: '群聊' }, { value: 'private', label: '私聊' }] as const" :key="option.value" type="button" class="tab" :class="{ 'tab-active': kind === option.value }" :aria-pressed="kind === option.value" @click="switchKind(option.value)">{{ option.label }}</button>
        </div>
      </div>
      <p v-if="contactsError" class="p-4 text-sm text-error" role="alert">{{ contactsError }}</p>
      <p v-else-if="!visible.length" class="p-5 text-sm text-base-content/70">{{ loading ? '正在加载会话…' : kind === 'group' ? '暂无群聊记录' : '暂无私聊记录' }}</p>
      <ul v-else class="min-h-0 flex-1 overflow-y-auto p-2">
        <li v-for="contact in visible" :key="contact.id">
          <button type="button" class="chat-contact" :aria-pressed="selected?.id === contact.id" @click="selected = contact">
            <ContactAvatar :contact="{ ...contact, name: name(contact) }" />
            <span class="min-w-0">
              <strong class="block truncate text-sm" :title="name(contact)">{{ name(contact) }}</strong>
              <span v-if="contact.fallbackName && contact.kind === 'group' && contact.lastSender && !/^[\da-f]{32,}$/i.test(contact.lastSender)" class="block truncate text-xs text-base-content/70">最近发言：{{ contact.lastSender }}</span>
              <time v-if="contact.timestamp" :datetime="contact.timestamp" class="block text-xs text-base-content/65">{{ time(contact) }}</time>
            </span>
          </button>
        </li>
      </ul>
    </aside>
    <div class="chat-main">
      <template v-if="selected">
        <header class="flex min-h-14 shrink-0 items-center gap-3 border-b border-base-300 bg-base-100 px-4">
          <button type="button" class="btn btn-ghost btn-sm sm:hidden" @click="selected = undefined">返回</button>
          <h2 class="min-w-0 truncate font-semibold" :title="name(selected)">{{ name(selected) }}</h2>
        </header>
        <div ref="log" class="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" aria-label="消息列表" tabindex="0">
          <p v-if="messageError" class="mb-3 text-sm text-error" role="alert">{{ messageError }}</p>
          <div v-if="before" class="mb-4 text-center"><button type="button" class="btn btn-sm" :disabled="paging" @click="earlier">查看更早消息</button></div>
          <ul class="space-y-5"><ChatMessage v-for="message in messages" :key="message.id" :message="message" /></ul>
        </div>
      </template>
      <p v-else class="m-auto p-5 text-sm text-base-content/70">选择一个会话查看记录</p>
    </div>
  </section>
</template>
