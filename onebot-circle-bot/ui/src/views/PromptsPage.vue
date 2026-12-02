<script setup lang="ts">
import { computed, ref } from 'vue'
import { fallbackNames, isFallback } from '../../../shared/ConversationContact.js'
import FloatingAdd from '../components/FloatingAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import { useReplySettings } from '../composables/useReplySettings.js'

const { settings, error, busy, save } = useReplySettings()
const dialog = ref<HTMLDialogElement>()
const groupId = ref('')
const editing = ref(false)
const text = ref('')
const inheriting = ref(false)
const localError = ref('')
const unassigned = computed(() => settings.value?.groups.filter(group => !Object.hasOwn(settings.value!.prompts, group.id)) ?? [])

function open(id?: string) {
  groupId.value = id ?? unassigned.value[0]?.id ?? ''
  const current = id ? settings.value?.prompts[id] : undefined
  inheriting.value = current === null && !isFallback(groupId.value)
  text.value = (inheriting.value ? settings.value?.prompts.private : current) ?? ''
  editing.value = !!id
  localError.value = ''
  dialog.value?.showModal()
}

async function submit(remove = false) {
  if (!settings.value || busy.value || !groupId.value) return
  const prompts = { ...settings.value.prompts }
  if (remove) delete prompts[groupId.value]
  else prompts[groupId.value] = inheriting.value && !isFallback(groupId.value) ? null : text.value
  if (!await save({ prompts })) { localError.value = error.value; error.value = ''; return }
  dialog.value?.close()
}
</script>

<template>
  <SettingsPage class="pb-20" :error="error" :loading="!settings">
    <div v-if="settings" class="surface-panel divide-y divide-base-300">
      <article v-for="group in settings.groups.filter(item => Object.hasOwn(settings!.prompts, item.id))" :key="group.id" class="p-5">
        <div class="flex items-center justify-between gap-4"><h2 class="font-semibold">{{ group.name }}</h2><button class="btn btn-sm" :disabled="busy" @click="open(group.id)">编辑</button></div>
        <p v-if="settings.prompts[group.id] === null" class="mt-2 text-sm text-base-content/65">继承「{{ fallbackNames.private }}」</p>
        <p class="mt-2 whitespace-pre-wrap wrap-anywhere text-sm leading-6 text-base-content/75">{{ (settings.prompts[group.id] === null ? settings.prompts.private : settings.prompts[group.id]) || '未填写提示词' }}</p>
      </article>
    </div>
    <FloatingAdd label="添加提示词" :disabled="!unassigned.length || busy" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="prompt-dialog-title" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="submit()">
      <h2 id="prompt-dialog-title" class="text-lg font-semibold">{{ editing ? '编辑提示词' : '添加提示词' }}</h2>
      <fieldset class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">用户组<select v-model="groupId" class="select w-full" :disabled="editing" required><option v-for="group in editing ? settings?.groups.filter(item => item.id === groupId) : unassigned" :key="group.id" :value="group.id">{{ group.name }}</option></select></label>
        <label v-if="!isFallback(groupId)" class="label gap-2 text-base-content"><input v-model="inheriting" type="checkbox" class="checkbox checkbox-sm">继承「{{ fallbackNames.private }}」</label>
        <label class="field-label">提示词<textarea v-if="inheriting" :value="settings?.prompts.private ?? ''" class="textarea w-full" rows="8" readonly></textarea><textarea v-else v-model="text" class="textarea w-full" rows="8" maxlength="32000"></textarea></label>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button v-if="editing && groupId !== 'group' && groupId !== 'private'" type="button" class="btn btn-ghost mr-auto text-error" :disabled="busy" @click="submit(true)">删除提示词</button><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn btn-primary" :disabled="busy">保存</button></div>
    </form>
  </dialog>
</template>
