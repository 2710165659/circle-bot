<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { fallbackNames, isFallback } from '../../../shared/ConversationContact.js'
import type { ConversationContact, ConversationKind } from '../../../shared/ConversationContact.js'
import { errorText } from '../api/request.js'
import { conversationContacts, labelConversation } from '../api/settings.js'
import ContactAvatar from '../components/groups/ContactAvatar.vue'
import ConversationPicker from '../components/groups/ConversationPicker.vue'
import FloatingAdd from '../components/FloatingAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import { useReplySettings } from '../composables/useReplySettings.js'
import type { UserGroup } from '../types/settings.js'

const { settings, error, busy, save } = useReplySettings()
const dialog = ref<HTMLDialogElement>()
const draft = ref<UserGroup>()
const deleting = ref<UserGroup>()
const contacts = ref<ConversationContact[]>()
const directoryError = ref('')
const localError = ref('')
const renaming = ref<ConversationContact>()
const contactName = ref('')
const naming = ref(false)
const confirming = ref(false)
const members = (group: UserGroup, kind: ConversationKind) => kind === 'group' ? group.groups : group.people
const contactKey = (contact: ConversationContact) => `${contact.kind}:${contact.id}`
const currentGroup = (contact: ConversationContact) => settings.value?.groups.find(group => members(group, contact.kind).includes(contact.id))
const groupName = (contact: ConversationContact) => currentGroup(contact)?.name ?? fallbackNames[contact.kind]
const selected = (contact: ConversationContact) => draft.value ? members(draft.value, contact.kind).includes(contact.id) : false

const directory = computed(() => {
  const result = new Map((contacts.value ?? []).map(contact => [contactKey(contact), contact]))
  for (const group of settings.value?.groups ?? []) for (const kind of ['group', 'private'] as const) {
    for (const id of members(group, kind)) {
      const key = `${kind}:${id}`
      if (!result.has(key)) result.set(key, { id, kind, name: `${kind === 'group' ? '群聊' : '私聊'} · ${id.slice(-6)}` })
    }
  }
  return [...result.values()]
})
const groupContacts = (group: UserGroup, kind: ConversationKind) => {
  const selected = members(group, kind)
  return directory.value.filter(contact => contact.kind === kind && selected.includes(contact.id))
}
const transfers = computed(() => {
  const group = draft.value
  if (!group) return []
  return directory.value.flatMap(contact => {
    const previous = currentGroup(contact)
    if (selected(contact) && previous?.id !== group.id) return [{ contact, from: groupName(contact), to: group.name }]
    if (!selected(contact) && previous?.id === group.id) return [{ contact, from: previous.name, to: fallbackNames[contact.kind] }]
    return []
  })
})

async function loadContacts() {
  directoryError.value = ''
  try { contacts.value = (await conversationContacts()).contacts }
  catch (cause) { directoryError.value = errorText(cause) }
}
onMounted(loadContacts)

function open(group?: UserGroup, remove = false) {
  deleting.value = remove ? group : undefined
  draft.value = remove ? undefined : group ? { ...group, groups: [...group.groups], people: [...group.people] }
    : { id: crypto.randomUUID(), name: '', groups: [], people: [] }
  confirming.value = false
  renaming.value = undefined
  localError.value = ''
  dialog.value?.showModal()
  void loadContacts()
}

function toggle(contact: ConversationContact) {
  if (!draft.value) return
  const ids = members(draft.value, contact.kind)
  const index = ids.indexOf(contact.id)
  if (index < 0) ids.push(contact.id)
  else ids.splice(index, 1)
}

function rename(contact: ConversationContact) {
  renaming.value = contact
  contactName.value = contact.fallbackName ? '' : contact.name
  localError.value = ''
}

async function saveName() {
  if (!renaming.value || naming.value) return
  naming.value = true
  localError.value = ''
  try {
    contacts.value = (await labelConversation(renaming.value.id, contactName.value)).contacts
    renaming.value = undefined
  } catch (cause) { localError.value = errorText(cause) }
  finally { naming.value = false }
}

async function submit() {
  if (!settings.value || busy.value || renaming.value) return
  const previous = settings.value.groups
  let next = previous.filter(group => group.id !== deleting.value?.id)
  const group = draft.value
  if (group) {
    if (transfers.value.length && !confirming.value) { confirming.value = true; return }
    const movingGroups = new Set(group.groups)
    const movingPeople = new Set(group.people)
    next = next.map(item => item.id === group.id ? group : {
      ...item, groups: item.groups.filter(id => !movingGroups.has(id)), people: item.people.filter(id => !movingPeople.has(id)),
    })
    if (!next.some(item => item.id === group.id)) next.push(group)
  }
  if (!await save({ groups: next, expectedGroups: previous })) { localError.value = error.value; error.value = ''; return }
  dialog.value?.close()
}
</script>

<template>
  <SettingsPage class="pb-20" :error="error" :loading="!settings">
    <div v-if="settings" class="surface-panel divide-y divide-base-300">
      <article v-for="group in settings.groups" :key="group.id" class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 p-4 sm:gap-x-6 sm:p-5">
        <div class="min-w-0 space-y-2">
          <div class="flex flex-wrap items-center gap-2"><h2 class="min-w-0 wrap-anywhere font-semibold">{{ group.name }}</h2><span v-if="isFallback(group.id)" class="badge badge-primary badge-soft badge-sm">兜底</span></div>
          <p v-if="isFallback(group.id)" class="text-sm text-base-content/70">自动接收所有尚未加入其他用户组的{{ group.id === 'group' ? '群聊，包括新加入的群。' : '私聊，包括新会话。' }}</p>
          <dl v-else class="grid grid-cols-[auto_minmax(0,1fr)] gap-y-1 text-sm text-base-content/70">
            <template v-if="group.groups.length">
              <dt>群聊：</dt><dd class="wrap-anywhere">{{ groupContacts(group, 'group').map(contact => contact.name).join('、') }}</dd>
            </template>
            <template v-if="group.people.length">
              <dt class="pt-1">私聊：</dt>
              <dd class="min-w-0">
                <ul class="flex flex-wrap gap-2">
                  <li v-for="contact in groupContacts(group, 'private')" :key="contact.id" class="contact-chip"><ContactAvatar :contact="contact" /><span>{{ contact.name }}</span></li>
                </ul>
              </dd>
            </template>
          </dl>
        </div>
        <div v-if="!isFallback(group.id)" class="grid justify-end gap-2 min-[480px]:grid-flow-col">
          <button type="button" class="btn min-h-11 min-w-16 sm:min-w-20" :disabled="busy" @click="open(group)">编辑</button>
          <button type="button" class="btn btn-outline btn-error min-h-11 min-w-16 sm:min-w-20" :disabled="busy" @click="open(group, true)">删除</button>
        </div>
      </article>
    </div>
    <FloatingAdd label="添加用户组" :disabled="!settings || busy" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="group-dialog-title" @cancel="(busy || naming) && $event.preventDefault()">
    <form class="modal-box max-w-xl" @submit.prevent="submit">
      <h2 id="group-dialog-title" class="text-lg font-semibold">{{ deleting ? '删除用户组' : renaming ? '编辑群聊名称' : confirming ? '确认调整成员' : settings?.groups.some(group => group.id === draft?.id) ? '编辑用户组' : '添加用户组' }}</h2>
      <p v-if="deleting" class="mt-4">删除「{{ deleting.name }}」后，该组的提示词和授权会移除。该组的会话将回到「全部群聊」或「全部私聊」。</p>
      <div v-else-if="renaming" class="mt-4">
        <label class="field-label">群聊名称<input v-model.trim="contactName" class="input w-full" maxlength="100" placeholder="留空恢复历史中的名称" :disabled="naming" @keydown.enter.prevent="saveName"></label>
      </div>
      <div v-else-if="confirming" class="mt-4 space-y-3">
        <p class="text-sm text-base-content/75">确认后，这些会话会移出原用户组，并应用新用户组的设置。</p>
        <ul class="contact-list" aria-label="待调整会话">
          <li v-for="transfer in transfers" :key="contactKey(transfer.contact)" class="flex items-center gap-3 border-b border-base-300 px-3 py-2 last:border-0">
            <ContactAvatar :contact="transfer.contact" /><div class="min-w-0"><p class="wrap-anywhere text-sm font-semibold">{{ transfer.contact.name }}</p><p class="wrap-anywhere text-sm text-base-content/70">{{ transfer.from }} → {{ transfer.to }}</p></div>
          </li>
        </ul>
      </div>
      <fieldset v-else-if="draft" class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">用户组名称<input v-model.trim="draft.name" class="input w-full" required maxlength="100"></label>
        <p v-if="directoryError" class="text-sm text-error" role="alert">{{ directoryError }} <button type="button" class="btn btn-ghost btn-xs" @click="loadContacts">重试</button></p>
        <p v-else-if="!contacts" class="text-sm text-base-content/70" role="status">正在读取历史会话…</p>
        <ConversationPicker :contacts="directory" :group-name="groupName" :selected="selected" :busy="busy" @toggle="toggle" @rename="rename" />
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action">
        <button v-if="confirming || renaming" type="button" class="btn" :disabled="busy || naming" @click="confirming = false; renaming = undefined; localError = ''">返回</button>
        <button v-else type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
        <button v-if="renaming" type="button" class="btn btn-primary" :disabled="naming" @click="saveName">保存群聊名称</button>
        <button v-else class="btn" :class="deleting ? 'btn-error' : 'btn-primary'" :disabled="busy">{{ deleting ? '删除' : confirming ? '确认调整' : '保存' }}</button>
      </div>
    </form>
  </dialog>
</template>
