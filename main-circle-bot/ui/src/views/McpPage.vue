<script setup lang="ts">
import { deepSeekToolDescriptions } from '../../../shared/deepSeekTools.js'
import { dshTools } from '../../../shared/dshTools.js'
import { onMounted, ref } from 'vue'
import { errorText } from '../api/request.js'
import { builtInTools, deepSeekSettings, discoverMcp, mcpSettings, saveDeepSeekSettings, saveMcpSettings } from '../api/settings.js'
import PageAdd from '../components/PageAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import type { McpEntry, Tool } from '../types/settings.js'

const entries = ref<McpEntry[]>()
const tools = ref<Tool[]>([])
const busy = ref(false)
const error = ref('')
const dialog = ref<HTMLDialogElement>()
const localError = ref('')
const draft = ref<McpEntry>()
const deleting = ref(false)
const headers = ref('')
const clearHeaders = ref(false)
const deepSeek = ref({ baseUrl: 'https://api.deepseek.com', hasApiKey: false })
const deepSeekDraft = ref({ baseUrl: 'https://api.deepseek.com', apiKey: '' })
const deepSeekDialog = ref<HTMLDialogElement>()

onMounted(async () => {
  try {
    const [settings, builtin, deepseek] = await Promise.all([mcpSettings(), builtInTools(), deepSeekSettings()])
    entries.value = settings.entries
    tools.value = builtin.tools
    deepSeek.value = deepseek
  } catch (cause) { error.value = errorText(cause) }
})

function open(entry?: McpEntry, remove = false) {
  draft.value = entry ? { ...entry } : { id: crypto.randomUUID(), name: '', url: '', transport: 'stream_http', enabled: true, tools: null }
  deleting.value = remove
  headers.value = ''
  clearHeaders.value = false
  localError.value = ''
  dialog.value?.showModal()
}

function openDeepSeekSettings() {
  deepSeekDraft.value = { baseUrl: deepSeek.value.baseUrl, apiKey: '' }
  localError.value = ''
  deepSeekDialog.value?.showModal()
}

async function submitDeepSeekSettings(clear = false) {
  if (busy.value) return
  busy.value = true
  localError.value = ''
  try {
    deepSeek.value = await saveDeepSeekSettings(clear ? deepSeek.value.baseUrl : deepSeekDraft.value.baseUrl.trim(), deepSeekDraft.value.apiKey, clear)
    deepSeekDialog.value?.close()
  } catch (cause) { localError.value = errorText(cause) }
  finally { busy.value = false }
}

async function submit() {
  if (!draft.value || !entries.value || busy.value) return
  busy.value = true
  error.value = ''
  localError.value = ''
  try {
    const next: McpEntry & { headers?: Record<string, string> } = { ...draft.value, name: draft.value.name.trim(), url: draft.value.url?.trim() }
    if (!deleting.value && next.transport !== 'builtin') {
      if (clearHeaders.value) next.headers = {}
      else if (headers.value.trim()) {
        const value = JSON.parse(headers.value)
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(value => typeof value !== 'string')) throw new Error('请求头应为 JSON 对象，值使用字符串。')
        next.headers = value
      }
    }
    const existing = entries.value.find(entry => entry.id === next.id)
    const updated = deleting.value ? entries.value.filter(entry => entry.id !== next.id)
      : existing ? entries.value.map(entry => entry.id === next.id ? next : entry) : [...entries.value, next]
    entries.value = (await saveMcpSettings(updated)).entries
    dialog.value?.close()
  } catch (cause) { localError.value = cause instanceof SyntaxError ? '请检查请求头的 JSON 格式。' : errorText(cause) }
  finally { busy.value = false }
}

async function discover(entry: McpEntry) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    entries.value = (await discoverMcp(entry.id)).entries
  } catch (cause) { error.value = errorText(cause) }
  finally { busy.value = false }
}

</script>

<template>
  <SettingsPage class="mcp-page pb-20" :error="error" :loading="!entries">
    <div v-if="entries" class="mcp-groups">
    <article v-for="entry in entries" :key="entry.id" class="mcp-card" :class="{ 'mcp-unconfigured': entry.id === 'deepseek' && !deepSeek.hasApiKey }">
      <header class="mcp-group-header">
        <div class="min-w-0">
          <h2 class="flex flex-wrap items-center gap-2 font-semibold"><span class="inline-flex items-center gap-2 wrap-anywhere">{{ entry.name }} <button v-if="entry.id === 'deepseek'" class="btn btn-square btn-ghost btn-sm" aria-label="DeepSeek 设置" title="设置" @click="openDeepSeekSettings"><svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m19.4 15 .1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 1 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3h-.2a1.8 1.8 0 1 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 1 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 1 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 3Z"/></svg></button></span> <span class="badge badge-sm badge-soft" :class="entry.enabled ? 'badge-primary' : ''">{{ entry.transport === 'builtin' ? '内置' : entry.transport }}</span><span v-if="!entry.enabled" class="badge badge-sm">已停用</span></h2>
          <p v-if="entry.url" class="mt-1 wrap-anywhere text-sm text-base-content/70">{{ entry.url }}</p>
        </div>
        <span v-if="entry.id === 'deepseek' && !deepSeek.hasApiKey" class="text-xs">未配置 API Key</span>
        <div v-if="entry.transport !== 'builtin'" class="flex flex-wrap gap-2">
          <button class="btn btn-sm" :disabled="busy" @click="discover(entry)">发现工具</button>
          <button class="btn btn-sm" :disabled="busy" @click="open(entry)">编辑</button>
          <button class="btn btn-sm btn-ghost text-error" :disabled="busy" @click="open(entry, true)">删除</button>
        </div>
      </header>
      <div v-if="entry.id === 'deepseek' || entry.transport === 'builtin' || entry.catalog?.length" class="mcp-group-tools">
        <div v-for="tool in (entry.id === 'dsh' ? dshTools : entry.id === 'deepseek' ? deepSeekToolDescriptions : entry.id === 'qq' ? tools : entry.catalog)" :key="tool.name" class="mcp-tool"><code class="wrap-anywhere text-sm">{{ tool.name }}</code><span class="text-sm text-base-content/75">{{ tool.description ?? '—' }}</span></div>
      </div>
      <p v-else class="p-5 text-sm text-base-content/70">{{ entry.catalog ? '该服务未提供工具。' : '点击「发现工具」查看该服务的工具列表。' }}</p>
    </article>
    </div>
    <PageAdd label="添加 MCP" :disabled="!entries || busy" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="mcp-dialog-title" @cancel="busy && $event.preventDefault()">
    <form v-if="draft" class="modal-box" @submit.prevent="submit">
      <h2 id="mcp-dialog-title" class="text-lg font-semibold">{{ deleting ? '删除 MCP' : entries?.some(entry => entry.id === draft?.id) ? '编辑 MCP' : '添加 MCP' }}</h2>
      <p v-if="deleting" class="mt-4">确定删除「{{ draft.name }}」？</p>
      <fieldset v-else class="grid gap-4 pt-4" :disabled="busy">
          <label class="field-label">名称<input v-model.trim="draft.name" class="input w-full" required maxlength="100"></label>
          <label class="field-label">传输协议<select v-model="draft.transport" class="select w-full"><option value="stream_http">Streamable HTTP (stream_http)</option><option value="sse">SSE (sse)</option></select></label>
          <label class="field-label">服务地址<input v-model.trim="draft.url" class="input w-full" type="url" required placeholder="https://example.com/mcp"></label>
          <label class="field-label">请求头（JSON，可选）<textarea v-model="headers" class="textarea w-full" rows="3" :disabled="clearHeaders" :placeholder="draft.hasHeaders ? '已保存请求头，留空则保留' : '{&quot;Authorization&quot;: &quot;Bearer …&quot;}'"></textarea></label>
          <label v-if="draft.hasHeaders" class="label gap-2 text-base-content"><input v-model="clearHeaders" type="checkbox" class="checkbox checkbox-sm">清除已保存的请求头</label>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn" :class="deleting ? 'btn-error' : 'btn-primary'" :disabled="busy">{{ deleting ? '删除' : '保存' }}</button></div>
    </form>
  </dialog>
  <dialog ref="deepSeekDialog" class="modal" aria-labelledby="deepseek-dialog-title" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="submitDeepSeekSettings()">
      <h2 id="deepseek-dialog-title" class="text-lg font-semibold">DeepSeek API 设置</h2>
      <fieldset class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">Base URL<input v-model.trim="deepSeekDraft.baseUrl" class="input w-full" type="url" required placeholder="https://api.deepseek.com"></label>
        <label class="field-label">API Key<input v-model="deepSeekDraft.apiKey" class="input w-full" type="password" :placeholder="deepSeek.hasApiKey ? '已保存，留空则保留现有密钥' : 'DeepSeek API Key'" autocomplete="new-password"></label>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action flex-wrap">
        <button v-if="deepSeek.hasApiKey" type="button" class="btn btn-ghost text-error mr-auto" :disabled="busy" @click="submitDeepSeekSettings(true)">移除密钥</button>
        <button type="button" class="btn" :disabled="busy" @click="deepSeekDialog?.close()">取消</button>
        <button class="btn btn-primary" :disabled="busy">保存</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.mcp-page :deep(.page-stack) { gap: 16px; }
.mcp-groups { display: grid; gap: 16px; }
.mcp-card { display: grid; grid-template-columns: 188px minmax(0, 1fr); min-width: 0; overflow: hidden; border: 1px solid var(--color-base-300); border-radius: 12px; background: var(--color-base-100); }
.mcp-group-header { display: flex; flex-direction: column; align-items: flex-start; gap: 16px; padding: 24px 20px; border-right: 1px solid var(--color-base-300); }
.mcp-card.mcp-unconfigured { background: var(--color-base-200); color: color-mix(in srgb, var(--color-base-content) 65%, transparent); filter: grayscale(1); }
.mcp-unconfigured .mcp-tool span { color: inherit; }
.mcp-unconfigured button { color: var(--color-base-content); }
.mcp-group-tools { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 24px; padding: 8px 24px; }
.mcp-tool { display: flex; min-width: 0; flex-direction: column; align-items: flex-start; gap: 8px; padding: 18px 0; }
.mcp-tool code { font-weight: 600; }
.mcp-tool span { line-height: 1.65; }
@media (max-width: 1100px) { .mcp-group-tools { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) {
  .mcp-card { grid-template-columns: minmax(0, 1fr); }
  .mcp-group-header { flex-direction: row; align-items: center; justify-content: space-between; padding: 16px 20px; border-right: 0; border-bottom: 1px solid var(--color-base-300); }
  .mcp-group-tools { grid-template-columns: minmax(0, 1fr); padding: 0 20px; }
}
</style>
