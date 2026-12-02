<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { aiProvider, aiProviders } from '../../../shared/AIProviders.js'
import type { AIProtocol } from '../../../shared/AIProviders.js'
import { errorText, request } from '../api/request.js'
interface Entry { protocol: AIProtocol; model: string; baseUrl: string }
const emit = defineEmits<{ failure: [message: string] }>()
const entry = ref<Entry | null>(null)
const runtimeError = ref('')
const loaded = ref(false)
const busy = ref(false)
const dialog = ref<HTMLDialogElement>()
const advanced = ref<HTMLDetailsElement>()
const formError = ref('')
const models = ref<{ id: string; name: string }[]>([])
const modelHint = ref('')
const connected = ref(false)
const defaults = () => ({ protocol: 'openai-completions' as AIProtocol, baseUrl: String(aiProviders[0].baseUrl), model: '', apiKey: '', maxTokens: 2048, temperature: '', topP: '', timeoutSeconds: 60, reasoning: 'off', completionMode: 'stream', parameters: '' })
const form = reactive(defaults())
watch(form, () => { connected.value = false })
const provider = computed(() => entry.value ? aiProvider(entry.value.protocol) : undefined)
let timer: ReturnType<typeof setInterval>
async function load() {
  try {
    const result = await request<{ entry: Entry | null; error?: string }>('/api/ai')
    entry.value = result.entry; runtimeError.value = result.error ?? ''; loaded.value = true
  } catch (error) { runtimeError.value = errorText(error) }
}
onMounted(() => { void load(); timer = setInterval(() => { if (!document.hidden && !busy.value && !dialog.value?.open) void load() }, 4000) })
onUnmounted(() => clearInterval(timer))
function choose(protocol: AIProtocol) {
  form.protocol = protocol; form.baseUrl = aiProvider(protocol).baseUrl; form.model = ''; models.value = []; modelHint.value = ''
}
function add() {
  Object.assign(form, defaults()); models.value = []; formError.value = ''; modelHint.value = ''; connected.value = false
  if (advanced.value) advanced.value.open = false
  dialog.value?.showModal()
}
function payload() {
  let parameters: unknown
  try { parameters = form.parameters.trim() ? JSON.parse(form.parameters) : {} }
  catch { throw new Error('自定义参数需要填写有效的 JSON 对象。') }
  return { ...form, parameters, temperature: form.temperature === '' ? undefined : Number(form.temperature), topP: form.topP === '' ? undefined : Number(form.topP) }
}
async function action(mode: 'save' | 'test' | 'models' | 'delete') {
  if (busy.value) return
  busy.value = true; formError.value = ''
  try {
    if (mode === 'models') {
      const result = await request<{ models: { id: string; name: string }[] }>('/api/ai/models', payload())
      models.value = result.models
      if (!form.model && models.value.length) form.model = models.value[0].id
      modelHint.value = models.value.length ? '' : '服务返回了空列表，可手动填写模型。'
    } else if (mode === 'test') {
      connected.value = false
      await request('/api/ai/test', payload()); connected.value = true
    } else if (mode === 'delete') {
      await request('/api/ai/delete', {}); await load()
    } else {
      await request('/api/ai', payload()); dialog.value?.close(); await load()
    }
  } catch (error) {
    if (mode === 'delete') emit('failure', errorText(error))
    else formError.value = errorText(error)
  } finally { busy.value = false }
}
</script>

<template>
  <div v-if="loaded && !entry" class="mb-3 flex justify-end"><button class="btn btn-primary btn-sm" @click="add">添加</button></div>
  <section v-if="entry && provider" class="card border border-base-300 bg-base-100">
    <div class="card-body flex-row items-center gap-4 p-5">
      <img :src="`/assets/providers/${provider.icon}.png`" class="size-9 object-contain" alt="">
      <div class="min-w-0 flex-1"><h2 class="font-semibold">{{ provider.name }}</h2><p>{{ entry.model }}</p><p class="truncate text-sm text-base-content/65" :title="entry.baseUrl">{{ entry.baseUrl }}</p></div>
      <button class="btn btn-sm" :disabled="busy" @click="action('delete')">删除</button>
    </div>
  </section>
  <p v-if="runtimeError" class="alert alert-error alert-soft mt-3" role="status">{{ runtimeError }}</p>
  <dialog ref="dialog" class="modal" aria-labelledby="ai-dialog-title" @close="form.apiKey = ''" @cancel="busy && $event.preventDefault()">
    <form class="modal-box max-w-xl" @submit.prevent="action('save')">
      <div class="flex items-center justify-between"><h2 id="ai-dialog-title" class="text-lg font-semibold">添加 AI 接入</h2><button type="button" class="btn btn-ghost btn-sm btn-square" aria-label="关闭" :disabled="busy" @click="dialog?.close()">×</button></div>
      <fieldset class="fieldset mt-3 gap-2" :disabled="busy">
        <span class="label">供应商 / API 协议</span>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="供应商与 API 协议">
          <button v-for="item in aiProviders" :key="item.id" type="button" class="btn btn-sm h-auto min-h-9 justify-start whitespace-normal px-2 py-1 text-left text-xs" :class="form.protocol === item.id ? 'btn-primary btn-soft' : ''" :aria-pressed="form.protocol === item.id" @click="choose(item.id)"><img :src="`/assets/providers/${item.icon}.png`" class="size-4 shrink-0 object-contain" alt="">{{ item.name }}</button>
        </div>
        <label class="label" for="ai-base-url">API 地址</label><input id="ai-base-url" v-model.trim="form.baseUrl" type="url" class="input input-sm w-full" required>
        <label class="label" for="ai-api-key">API Key</label><input id="ai-api-key" v-model="form.apiKey" type="password" class="input input-sm w-full" autocomplete="new-password">
        <label class="label" for="ai-model">模型</label>
        <div class="flex gap-2"><input id="ai-model" v-model.trim="form.model" class="input input-sm min-w-0 flex-1" list="ai-model-options" autocomplete="off" required><button type="button" class="btn btn-sm" @click="action('models')">抓取</button></div>
        <datalist id="ai-model-options"><option v-for="model in models" :key="model.id" :value="model.id" :label="model.name"></option></datalist>
        <p v-if="modelHint" class="text-sm text-base-content/65" role="status">{{ modelHint }}</p>
        <details ref="advanced" class="collapse collapse-arrow mt-2 border border-base-300">
          <summary class="collapse-title min-h-0 py-2 text-sm font-semibold">高级参数</summary>
          <div class="collapse-content grid gap-2 sm:grid-cols-2">
            <label class="grid gap-1">最大输出 tokens<input v-model.number="form.maxTokens" class="input input-sm w-full" type="number" min="1" max="1000000" required></label>
            <label class="grid gap-1">Temperature<input v-model="form.temperature" class="input input-sm w-full" type="number" min="0" max="2" step="any" placeholder="默认"></label>
            <label class="grid gap-1">Top P<input v-model="form.topP" class="input input-sm w-full" type="number" min="0" max="1" step="any" placeholder="默认"></label>
            <label class="grid gap-1">思考强度<select v-model="form.reasoning" class="select select-sm w-full"><option value="off">默认</option><option value="low">低</option><option value="medium">中</option><option value="high">高</option></select></label>
            <label class="grid gap-1">超时（秒）<input v-model.number="form.timeoutSeconds" class="input input-sm w-full" type="number" min="1" max="600" required></label>
            <label class="grid gap-1">Chat Completions 响应<select v-model="form.completionMode" class="select select-sm w-full"><option value="stream">标准流式</option><option value="complete">完整响应</option><option value="replay">完整响应并去除历史回显</option></select></label>
            <label class="grid gap-1 sm:col-span-2">自定义参数（JSON）<textarea v-model="form.parameters" class="textarea w-full font-mono" rows="3" spellcheck="false"></textarea></label>
          </div>
        </details>
      </fieldset>
      <p v-if="formError" class="alert alert-error alert-soft mt-3" role="alert">{{ formError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="busy" @click="action('test')">{{ connected ? '已连通 · 重新测试' : '测试连接' }}</button><button type="submit" class="btn btn-primary" :disabled="busy">添加</button></div>
    </form>
  </dialog>
</template>

