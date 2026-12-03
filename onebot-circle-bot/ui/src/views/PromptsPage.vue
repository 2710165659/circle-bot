<script setup lang="ts">
import { computed, ref } from 'vue'
import { isFallback } from '../../../shared/ConversationContact.js'
import { defaultPrompts } from '../../../shared/defaultPrompts.js'
import FloatingAdd from '../components/FloatingAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import { useReplySettings } from '../composables/useReplySettings.js'

const { settings, error, busy, save } = useReplySettings()
const dialog = ref<HTMLDialogElement>()
const groupId = ref('')
const editing = ref(false)
const text = ref('')
const localError = ref('')
const unassigned = computed(() => settings.value?.groups.filter(group => !Object.hasOwn(settings.value!.prompts, group.id)) ?? [])
const defaultText = (id: string) => isFallback(id) ? defaultPrompts[id] : settings.value?.prompts.private ?? defaultPrompts.private

function open(id?: string) {
  groupId.value = id ?? unassigned.value[0]?.id ?? ''
  text.value = (id ? settings.value?.prompts[id] : undefined) ?? defaultText(groupId.value)
  editing.value = !!id
  localError.value = ''
  dialog.value?.showModal()
}

async function submit(remove = false) {
  if (!settings.value || busy.value || !groupId.value) return
  const prompts = { ...settings.value.prompts }
  if (remove) delete prompts[groupId.value]
  else prompts[groupId.value] = text.value
  if (!await save({ prompts })) { localError.value = error.value; error.value = ''; return }
  dialog.value?.close()
}

async function restore(id: string) {
  if (!settings.value || busy.value) return
  await save({ prompts: { ...settings.value.prompts, [id]: defaultText(id) } })
}
</script>

<template>
  <SettingsPage class="pb-20" :error="error" :loading="!settings">
    <div v-if="settings" class="surface-panel divide-y divide-base-300">
      <article v-for="group in settings.groups.filter(item => Object.hasOwn(settings!.prompts, item.id))" :key="group.id" class="p-5">
        <div class="flex items-start justify-between gap-4">
          <h2 class="min-w-0 wrap-anywhere font-semibold">{{ group.name }}</h2>
          <div class="grid shrink-0 gap-2 min-[480px]:grid-flow-col">
            <button class="btn min-h-11 min-w-16 sm:min-w-20" :disabled="busy" @click="open(group.id)">编辑</button>
            <button class="btn btn-outline min-h-11 min-w-16 sm:min-w-20" :disabled="busy || settings.prompts[group.id] === defaultText(group.id)" @click="restore(group.id)">恢复默认</button>
          </div>
        </div>
        <p class="mt-2 whitespace-pre-wrap wrap-anywhere text-sm leading-6 text-base-content/75">{{ (settings.prompts[group.id] ?? defaultText(group.id)) || '未填写提示词' }}</p>
      </article>
    </div>
    <FloatingAdd label="添加提示词" :disabled="!unassigned.length || busy" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="prompt-dialog-title" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="submit()">
      <h2 id="prompt-dialog-title" class="text-lg font-semibold">{{ editing ? '编辑提示词' : '添加提示词' }}</h2>
      <fieldset class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">用户组<select v-model="groupId" class="select w-full" :disabled="editing" required><option v-for="group in editing ? settings?.groups.filter(item => item.id === groupId) : unassigned" :key="group.id" :value="group.id">{{ group.name }}</option></select></label>
        <label class="field-label">提示词<textarea v-model="text" class="textarea w-full" rows="8" maxlength="32000"></textarea></label>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button v-if="editing && groupId !== 'group' && groupId !== 'private'" type="button" class="btn btn-ghost mr-auto text-error" :disabled="busy" @click="submit(true)">删除提示词</button><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn btn-primary" :disabled="busy">保存</button></div>
    </form>
  </dialog>
</template>
