<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ConversationContact, ConversationKind } from '../../../../shared/ConversationContact.js'
import ContactAvatar from './ContactAvatar.vue'

const props = defineProps<{
  contacts: ConversationContact[]
  busy: boolean
  selected: (contact: ConversationContact) => boolean
  groupName: (contact: ConversationContact) => string
}>()
const emit = defineEmits<{ toggle: [contact: ConversationContact]; rename: [contact: ConversationContact] }>()
const kind = ref<ConversationKind>('group')
const search = ref('')
const onlySelected = ref(false)
const visible = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return props.contacts.filter(contact => contact.kind === kind.value && (!onlySelected.value || props.selected(contact)) &&
    (!query || [contact.name, contact.lastSender, props.groupName(contact), contact.id].some(value => value?.toLocaleLowerCase().includes(query))))
})
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' })

function detail(contact: ConversationContact) {
  const sender = contact.kind === 'group' && contact.lastSender && contact.lastSender !== '未提供昵称' ? `最近发言：${contact.lastSender}` : ''
  const when = contact.timestamp && Number.isFinite(Date.parse(contact.timestamp)) ? `最近消息 ${date.format(Date.parse(contact.timestamp))}` : ''
  return [sender, when].filter(Boolean).join(' · ')
}
</script>

<template>
  <section aria-label="历史会话选择">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="tabs tabs-box" aria-label="历史会话类型">
        <button v-for="option in [{ value: 'group', label: '群聊' }, { value: 'private', label: '私聊' }] as const" :key="option.value" type="button" class="tab" :class="{ 'tab-active': kind === option.value }" :aria-pressed="kind === option.value" @click="kind = option.value">{{ option.label }}</button>
      </div>
      <label class="label gap-2 text-sm text-base-content"><input v-model="onlySelected" type="checkbox" class="checkbox checkbox-xs">只看已选</label>
    </div>
    <input v-model="search" class="input my-3 w-full" type="search" aria-label="搜索历史会话" placeholder="搜索名称、最近发言人或所属组">
    <ul v-if="visible.length" class="contact-list" aria-label="历史会话">
      <li v-for="contact in visible" :key="`${contact.kind}:${contact.id}`" class="contact-row">
        <label class="contact-choice">
          <input :checked="selected(contact)" :disabled="busy" type="checkbox" class="checkbox checkbox-primary checkbox-sm" :aria-label="`选择 ${contact.name}`" @change="emit('toggle', contact)">
          <ContactAvatar :contact="contact" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-semibold" :title="contact.name">{{ contact.name }}</span>
            <span v-if="detail(contact)" class="block truncate text-xs text-base-content/65">{{ detail(contact) }}</span>
            <span class="block truncate text-xs text-primary">{{ groupName(contact) }}</span>
          </span>
        </label>
        <button v-if="contact.kind === 'group' && contact.timestamp" type="button" class="btn btn-ghost btn-xs" :disabled="busy" :aria-label="`编辑 ${contact.name} 的群聊名称`" @click="emit('rename', contact)">{{ contact.fallbackName ? '命名' : '改名' }}</button>
      </li>
    </ul>
    <p v-else class="contact-list px-4 py-5 text-sm text-base-content/70">{{ search || onlySelected ? '没有符合条件的会话。' : kind === 'group' ? '暂无群聊历史。' : '暂无私聊历史。' }}</p>
  </section>
</template>
