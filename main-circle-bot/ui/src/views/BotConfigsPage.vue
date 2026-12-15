<script setup lang="ts">
import { nextTick, onMounted, ref, toRaw } from 'vue'
import type { BotEntry } from '../../../server/custom-agent/BotConfig.js'
import { messageTriggerError } from '../../../shared/MessageTrigger.js'
import { errorText, request } from '../api/request.js'
import SettingsPage from '../components/SettingsPage.vue'
import PageAdd from '../components/PageAdd.vue'
import NavIcon from '../components/NavIcon.vue'
import ConfigEditor from '../components/bots/ConfigEditor.vue'
import { assignConfig, configFields, fieldNames, newConfig, type ConfigCatalog, type ConfigField } from '../components/bots/configFields.js'

const catalog = ref<ConfigCatalog>()
const busy = ref(false)
const error = ref('')
const localError = ref('')
const dialog = ref<HTMLDialogElement>()
const draft = ref<BotEntry>()
const field = ref<ConfigField>('create')

onMounted(async () => {
  try { catalog.value = await request<ConfigCatalog>('/api/bot-config') }
  catch (cause) { error.value = errorText(cause) }
})
async function open(key: ConfigField, entry?: BotEntry) {
  if (!catalog.value || busy.value) return
  field.value = key
  draft.value = entry ? structuredClone(toRaw(entry)) : newConfig(catalog.value)
  localError.value = ''
  await nextTick()
  dialog.value?.showModal()
}
async function persist(entries: BotEntry[]) {
  if (!catalog.value || busy.value) return
  busy.value = true
  error.value = ''
  localError.value = ''
  try {
    const result = await request<{ entries: BotEntry[] }>('/api/bot-config', { version: 1, entries })
    catalog.value.entries = result.entries
    dialog.value?.close()
  } catch (cause) {
    if (dialog.value?.open) localError.value = errorText(cause)
    else error.value = errorText(cause)
  } finally { busy.value = false }
}
function save() {
  if (!draft.value || !catalog.value) return
  localError.value = messageTriggerError(draft.value.trigger)
  if (localError.value) return
  const { entries } = catalog.value
  const current = draft.value
  return persist(field.value === 'remove' ? entries.filter(item => item.id !== current.id) : assignConfig(entries, current))
}
function toggle(entry: BotEntry) {
  if (!catalog.value) return
  if (!entry.enabled && !entry.modelId) return open('model', { ...entry, enabled: true })
  return persist(catalog.value.entries.map(item => item === entry ? { ...entry, enabled: !entry.enabled } : item))
}
</script>

<template>
  <SettingsPage :error="error" :loading="!catalog">
    <PageAdd label="添加会话配置" :disabled="!catalog || busy" @click="open('create')" />
    <template v-if="catalog">
      <article v-for="entry in catalog.entries" :key="entry.id" class="surface-panel config-row">
        <header>
          <span class="config-icon"><NavIcon :name="entry.kind === 'group' ? 'groups' : entry.kind === 'private' ? 'person' : 'replies'" /></span>
          <div class="min-w-0 flex-1">
            <h2 v-if="entry.builtin" class="font-semibold">{{ entry.name }}</h2>
            <button v-else class="flex max-w-full items-center gap-2 font-semibold hover:text-primary" :disabled="busy" @click="open('name', entry)">
              <span class="truncate">{{ entry.name }}</span><NavIcon name="edit" class="size-4 text-base-content/50" />
            </button>
            <p v-if="entry.builtin" class="mt-1 text-xs text-base-content/65">用于未单独分配的{{ entry.kind === 'group' ? '群聊' : '私聊' }}</p>
            <button v-else class="mt-1 text-xs text-primary" :disabled="busy" @click="open('contacts', entry)">生效会话 · {{ entry.groups.length }} 群聊 / {{ entry.people.length }} 私聊</button>
          </div>
          <button v-if="!entry.builtin" class="btn btn-ghost btn-sm text-error" :disabled="busy" @click="open('remove', entry)">删除</button>
          <button role="switch" :aria-checked="entry.enabled" :aria-label="`${entry.name}启用`" class="flex items-center gap-2 text-sm" :disabled="busy" @click="toggle(entry)">
            <span :class="entry.enabled ? 'text-primary' : 'text-base-content/60'">{{ entry.enabled ? '已启用' : '已停用' }}</span>
            <span class="switch-track" aria-hidden="true"></span>
          </button>
        </header>
        <div class="config-fields">
          <button v-for="item in configFields(entry, catalog)" :key="item.key" :disabled="busy" @click="open(item.key, entry)">
            <span>{{ item.label }}</span><strong class="truncate">{{ item.value }}</strong><NavIcon name="arrow" />
          </button>
        </div>
      </article>
    </template>
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="config-title" @close="draft = undefined" @cancel="busy && $event.preventDefault()">
    <form v-if="draft && catalog" class="modal-box" :class="field === 'tools' ? 'max-w-5xl' : ['prompt', 'skills', 'contacts'].includes(field) ? 'max-w-2xl' : 'max-w-md'" @submit.prevent="save">
      <h2 id="config-title" class="mb-5 flex flex-wrap items-center gap-2 text-lg font-semibold">{{ fieldNames[field] }}<span v-if="!['create', 'remove', 'name'].includes(field)" class="truncate text-sm font-normal text-base-content/60">{{ draft.name }}</span></h2>
      <fieldset class="grid min-w-0 gap-4" :disabled="busy">
        <ConfigEditor v-model="draft" :field="field" :catalog="catalog" :busy="busy" />
      </fieldset>
      <p v-if="localError" class="mt-3 text-sm text-error" role="alert">{{ localError }}</p>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="busy" :autofocus="field === 'remove'" @click="dialog?.close()">取消</button>
        <button class="btn" :class="field === 'remove' ? 'btn-error' : 'btn-primary'" :disabled="busy || (field === 'model' && draft.enabled && !draft.modelId)">{{ busy ? '保存中…' : field === 'remove' ? '确认删除' : '保存' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.config-row { overflow: hidden; min-width: 0; container-type: inline-size; }
header { display: flex; align-items: center; flex-wrap: wrap; gap: .8rem; padding: 1.2rem 1.5rem; border-bottom: 1px solid var(--color-base-300); }
.config-icon { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; background: #edf3ff; color: var(--color-primary); border-radius: .7rem; }
button { cursor: pointer; }
button:disabled { cursor: wait; }
.switch-track { background: #bcc8d8; border-radius: 1rem; padding: 3px; width: 2.2rem; }
.switch-track::before { content: ''; display: block; width: .9rem; height: .9rem; border-radius: 50%; background: white; transition: transform 150ms; }
[aria-checked=true] .switch-track { background: var(--color-primary); }
[aria-checked=true] .switch-track::before { transform: translateX(.92rem); }
.config-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); background: #e9eef6; gap: 1px; }
.config-fields button { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; text-align: left; padding: 1.1rem 1.5rem; gap: .35rem .8rem; background: white; transition: background 150ms; }
.config-fields button:is(:hover,:focus-visible) { background: #f6f9ff; color: var(--color-primary); outline-offset: -3px; }
.config-fields span { font-size: .8rem; color: #62728b; }
.config-fields strong { font-size: .9rem; font-weight: 550; }
.config-fields svg { grid-area: 1 / 2 / 3; width: 1rem; color: #8496b0; }
@container (width < 46rem) { .config-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (width < 31rem) {
  header { padding: 1rem; gap: .5rem; }
  header > div:has(button) { flex-basis: calc(100% - 4rem); }
  header button[role=switch] { margin-left: auto; }
  header button[role=switch] span:first-child { display: none; }
  .config-fields { grid-template-columns: minmax(0,1fr); }
  .config-fields button { grid-template-columns: 5rem minmax(0, 1fr) auto; padding: .95rem 1rem; }
  .config-fields svg { grid-area: auto; }
  .config-fields strong { text-align: right; }
}
</style>
