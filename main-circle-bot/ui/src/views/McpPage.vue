<script setup lang="ts">
import { deepSeekToolDescriptions } from '../../../shared/deepSeekTools.js'
import { defaultImageSettings } from '../../../shared/imageGeneration.js'
import { groupTools, serviceGroup } from '../../../shared/toolGroups.js'
import McpGroup from '../components/McpGroup.vue'
import ImageSettingsDialog from '../components/ImageSettingsDialog.vue'
import { computed, onMounted, ref } from 'vue'
import { errorText } from '../api/request.js'
import { configId } from '../utils/configId.js'
import { builtInTools, deepSeekSettings, discoverMcp, imageSettings, mcpSettings, saveDeepSeekSettings, saveMcpSettings } from '../api/settings.js'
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
const image = ref(defaultImageSettings)
const imageDialog = ref<InstanceType<typeof ImageSettingsDialog>>()
const deepSeek = ref({ baseUrl: 'https://api.deepseek.com', hasApiKey: false, useFetchApi: false })
const deepSeekDraft = ref({ baseUrl: 'https://api.deepseek.com', apiKey: '', useFetchApi: false })
const deepSeekDialog = ref<HTMLDialogElement>()

onMounted(async () => {
  try {
    const [settings, builtin, deepseek, generation] = await Promise.all([mcpSettings(), builtInTools(), deepSeekSettings(), imageSettings()])
    entries.value = settings.entries
    tools.value = builtin.tools
    deepSeek.value = deepseek
    image.value = generation
  } catch (cause) { error.value = errorText(cause) }
})

const groups = computed(() => {
  const result = new Map<string, { entry: McpEntry; name: string; tools: Tool[] }>()
  for (const entry of entries.value ?? []) {
    const service = serviceGroup(entry.id, entry.name)
    const group = result.get(service.id) ?? { entry, name: service.name, tools: [] as Tool[] }
    const catalog: readonly Tool[] = entry.id === 'qq' ? tools.value : entry.id === 'deepseek' ? deepSeekToolDescriptions : entry.catalog ?? []
    for (const { name, description } of groupTools(catalog, entry.transport === 'builtin')) {
      group.tools.push({ name, description })
    }
    result.set(service.id, group)
  }
  return [...result.values()]
})

function open(entry?: McpEntry, remove = false) {
  draft.value = entry ? { ...entry } : { id: configId(), name: '', url: '', transport: 'stream_http', enabled: true, tools: null }
  deleting.value = remove
  headers.value = ''
  clearHeaders.value = false
  localError.value = ''
  dialog.value?.showModal()
}

function openDeepSeekSettings() {
  deepSeekDraft.value = { baseUrl: deepSeek.value.baseUrl, apiKey: '', useFetchApi: deepSeek.value.useFetchApi }
  localError.value = ''
  deepSeekDialog.value?.showModal()
}

async function submitDeepSeekSettings(clear = false) {
  if (busy.value) return
  busy.value = true
  localError.value = ''
  try {
    deepSeek.value = await saveDeepSeekSettings(clear ? deepSeek.value.baseUrl : deepSeekDraft.value.baseUrl.trim(), deepSeekDraft.value.apiKey, deepSeekDraft.value.useFetchApi, clear)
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
      <McpGroup v-for="{ entry, name, tools: catalog } in groups" :key="entry.id" :name="name" :count="`${catalog.length} 个工具`">
        <template #actions>
          <template v-if="entry.id === 'deepseek' || entry.id === 'image'">
            <span v-if="!(entry.id === 'deepseek' ? deepSeek : image).hasApiKey" class="text-xs text-base-content/60">{{ entry.id === 'image' ? '未配置生图密钥' : '未配置密钥' }}</span>
            <span v-else-if="entry.id === 'image'" class="max-w-48 truncate text-xs text-base-content/70">{{ image.model }}</span>
            <button type="button" class="btn btn-sm" :aria-label="`${entry.name}设置`" @click="entry.id === 'deepseek' ? openDeepSeekSettings() : imageDialog?.open()">{{ entry.id === 'image' ? '生图设置' : '设置' }}</button>
          </template>
          <div v-if="entry.transport !== 'builtin'" class="flex flex-wrap gap-2">
            <button class="btn btn-sm" :disabled="busy" @click="discover(entry)">发现工具</button>
            <button class="btn btn-sm" :disabled="busy" @click="open(entry)">编辑</button>
            <button class="btn btn-sm btn-ghost text-error" :disabled="busy" @click="open(entry, true)">删除</button>
          </div>
        </template>
        <p v-if="entry.url" class="px-5 pt-4 wrap-anywhere text-sm text-base-content/70">{{ entry.transport }} · {{ entry.url }}</p>
        <div v-if="catalog.length" class="mcp-group-tools">
          <div v-for="tool in catalog" :key="tool.name" class="mcp-tool">
            <code class="wrap-anywhere text-sm">{{ tool.name }}</code>
            <span class="wrap-anywhere text-sm text-base-content/75">{{ tool.description ?? '—' }}</span>
          </div>
        </div>
        <p v-else class="p-5 text-sm text-base-content/70">{{ entry.catalog ? '该服务未提供工具。' : '点击「发现工具」查看该服务的工具列表。' }}</p>
      </McpGroup>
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
  <ImageSettingsDialog ref="imageDialog" v-model="image" />
  <dialog ref="deepSeekDialog" class="modal" aria-labelledby="deepseek-dialog-title" @close="deepSeekDraft.apiKey = ''" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="submitDeepSeekSettings()">
      <h2 id="deepseek-dialog-title" class="text-lg font-semibold">DeepSeek API 设置</h2>
      <fieldset class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">Base URL<input v-model.trim="deepSeekDraft.baseUrl" class="input w-full" type="url" required placeholder="https://api.deepseek.com"></label>
        <label class="field-label">API Key<input v-model="deepSeekDraft.apiKey" class="input w-full" type="password" :placeholder="deepSeek.hasApiKey ? '已保存，留空则保留现有密钥' : 'DeepSeek API Key'" autocomplete="new-password"></label>
        <label class="field-label">DSH 网页读取<select v-model="deepSeekDraft.useFetchApi" class="select w-full">
          <option :value="false">HTTP 直接读取</option><option :value="true">DeepSeek Fetch API</option>
        </select></label>
        <p class="text-xs text-base-content/65">DSH 网页搜索使用上方密钥。网页读取可单独选择服务。</p>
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
.mcp-tool { display: flex; min-width: 0; flex-direction: column; align-items: flex-start; gap: 8px; padding: 18px 0; }
.mcp-tool code { font-weight: 600; }
.mcp-tool span { line-height: 1.65; }
</style>
