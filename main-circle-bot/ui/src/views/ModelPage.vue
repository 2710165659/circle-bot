<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { aiProvider, aiProviders } from '../../../shared/AIProviders.js'
import { defaultContextWindow, defaultMaxTokens, defaultOptions, defaultRetryCodes, reasoningLevels, type Reasoning, type ReasoningEfforts } from '../../../shared/modelProfile.js'
import type { AISettings } from '../../../server/custom-agent/AIConfig.js'
import type { AIProtocol } from '../../../shared/AIProviders.js'
import { errorText, request } from '../api/request.js'
import SettingsPage from '../components/SettingsPage.vue'
import PageAdd from '../components/PageAdd.vue'

type Entry = Omit<AISettings, 'apiKey'> & { hasApiKey: boolean }
const entries = ref<Entry[]>([])
const loaded = ref(false)
const busy = ref(false)
const error = ref('')
const dialog = ref<HTMLDialogElement>()
const advanced = ref<HTMLDetailsElement>()
const editingId = ref('')
const formError = ref('')
const models = ref<{ id: string; name: string }[]>([])
const modelHint = ref('')
const manualModel = ref(false)
const connected = ref(false)
const confirmingDelete = ref(false)
function modelDraft(current?: Entry) {
  const options = current?.options ?? defaultOptions()
  return {
    protocol: current?.protocol ?? 'openai-completions' as AIProtocol,
    baseUrl: current?.baseUrl ?? String(aiProviders[0].baseUrl),
    modelName: current?.modelName ?? '',
    efforts: { ...current?.reasoningEfforts } as ReasoningEfforts,
    retryCodes: (options.retryPolicy.retryableCodes ?? defaultRetryCodes).join(', '),
    model: current?.model ?? '', name: current?.name ?? '', apiKey: '',
    maxTokens: current?.maxTokens ?? defaultMaxTokens,
    maxContext: current?.maxContext ?? defaultContextWindow,
    timeoutSeconds: current?.timeoutSeconds ?? 300,
    reasoning: current?.reasoning ?? 'off', multimodal: current?.multimodal ?? false,
    options: { ...options, retryPolicy: { maxRetries: 5, ...options.retryPolicy, backoff: { ...options.retryPolicy.backoff } } },
  }
}
const form = reactive(modelDraft())
watch(() => [form.baseUrl, form.apiKey], () => {
  models.value = []
  modelHint.value = ''
  connected.value = false
})
const levels = computed(() => reasoningLevels.filter(level => level !== 'max' || form.protocol !== 'google-generative-ai'))
const thinking = computed(() => Object.keys(form.efforts).length > 0)
const enabledLevels = computed(() => levels.value.filter(level => Object.hasOwn(form.efforts, level)))
function toggleThinking() {
  form.efforts = thinking.value ? {} : { low: 'low', medium: 'medium', high: 'high' }
  form.reasoning = thinking.value ? 'medium' : 'off'
}
function toggleLevel(level: Reasoning) {
  if (Object.hasOwn(form.efforts, level)) delete form.efforts[level]
  else form.efforts[level] = level === 'off' ? null : level
  if (!enabledLevels.value.includes(form.reasoning)) form.reasoning = enabledLevels.value[0] ?? 'off'
}
const editing = computed(() => !!editingId.value)

async function load() {
  try { const result = await request<{ entries: Entry[] }>('/api/ai'); entries.value = result.entries; loaded.value = true }
  catch (cause) { error.value = errorText(cause) }
}
onMounted(load)

function open(current?: Entry) {
  editingId.value = current?.id ?? ''
  Object.assign(form, modelDraft(current))
  models.value = []; formError.value = ''; modelHint.value = ''; connected.value = false
  confirmingDelete.value = false
  if (advanced.value) advanced.value.open = false
  dialog.value?.showModal()
}

function choose(protocol: AIProtocol) {
  form.protocol = protocol
  form.baseUrl = aiProvider(protocol).baseUrl
  form.model = ''
  form.options.maxTokensField = undefined
  if (thinking.value && protocol === 'google-generative-ai') {
    form.efforts = { low: 'low', medium: 'medium', high: 'high' }
    form.reasoning = 'medium'
  }
  models.value = []
  modelHint.value = ''
  connected.value = false
}
function payload() {
  const { retryCodes, efforts, options, ...fields } = form
  const retryPolicy = { ...options.retryPolicy, retryableCodes: retryCodes.split(/[,，\s]+/).filter(Boolean) }
  return { ...fields, id: editingId.value || undefined, reasoningEfforts: thinking.value ? efforts : undefined, options: { ...options, retryPolicy } }
}
async function action(mode: 'save' | 'test' | 'models' | 'delete', id?: string) {
  if (busy.value) return
  busy.value = true; formError.value = ''
  try {
    if (mode === 'models') {
      models.value = []
      modelHint.value = ''
      const result = await request<{ models: { id: string; name: string }[] }>('/api/ai/models', payload())
      models.value = result.models
      manualModel.value = false
      if (!form.model && models.value.length) form.model = models.value[0].id
      modelHint.value = models.value.length ? '' : '服务返回了空列表，可手动填写模型。'
    } else if (mode === 'test') { connected.value = false; await request('/api/ai/test', payload()); connected.value = true }
    else if (mode === 'delete') { await request('/api/ai/delete', { id }); await load(); dialog.value?.close() }
    else { const result = await request<{ entry: Entry }>('/api/ai', payload()); editingId.value = result.entry.id; await load(); dialog.value?.close() }
  } catch (cause) { formError.value = errorText(cause) }
  finally { busy.value = false }
}
</script>

<template>
  <SettingsPage :error="error" :loading="!loaded">
    <PageAdd label="添加模型" :disabled="!loaded || busy" @click="open()" />
    <p v-if="loaded && !entries.length" class="surface-panel p-6 text-sm text-base-content/70">暂无模型，请从右上角添加。</p>
    <div v-if="entries.length" class="grid gap-4 md:grid-cols-2">
      <article v-for="entry in entries" :key="entry.id" class="card border border-base-300 bg-base-100">
        <div class="card-body flex-row flex-wrap items-center gap-4 p-5">
          <img :src="`/assets/providers/${aiProvider(entry.protocol).icon}.png`" class="size-9 object-contain" alt="">
          <div class="min-w-0 flex-1"><h2 class="wrap-anywhere font-semibold">{{ entry.name || aiProvider(entry.protocol).name }}</h2><p class="wrap-anywhere">{{ entry.modelName || entry.model }}</p><p class="truncate text-sm text-base-content/65" :title="entry.baseUrl">{{ entry.baseUrl }}</p></div>
          <div class="ml-auto flex shrink-0 gap-2"><button class="btn" :disabled="busy" @click="open(entry)">编辑</button><button class="btn btn-ghost text-error" :disabled="busy" @click="open(entry); confirmingDelete = true">删除</button></div>
        </div>
      </article>
    </div>
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="ai-dialog-title" @close="form.apiKey = ''" @cancel="busy && $event.preventDefault()">
    <form class="modal-box max-w-2xl" @submit.prevent="action('save')">
      <div class="flex items-center justify-between"><h2 id="ai-dialog-title" class="text-lg font-semibold">{{ editing ? '编辑模型' : '添加模型' }}</h2><button type="button" class="btn btn-ghost btn-sm btn-square" aria-label="关闭" :disabled="busy" @click="dialog?.close()">×</button></div>
      <fieldset class="mt-5 grid min-w-0 gap-4 text-sm" :disabled="busy">
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="field-label">供应商名称<input v-model.trim="form.name" class="input w-full" maxlength="100" placeholder="自定义名称" required autofocus></label>
          <label class="field-label">API 协议
            <select class="select w-full" :value="form.protocol" @change="choose(($event.target as HTMLSelectElement).value as AIProtocol)">
              <option v-for="item in aiProviders" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
          </label>
        </div>
        <label class="field-label">Base URL<input v-model.trim="form.baseUrl" type="url" class="input w-full" required></label>
        <label class="field-label">API Key<input v-model="form.apiKey" type="password" class="input w-full" autocomplete="new-password" :placeholder="editing ? '留空保留已保存的密钥' : undefined" :required="!editing"></label>
        <section class="grid min-w-0 gap-3 rounded-box border border-base-300 p-4">
          <label class="field-label" for="model-id">模型 ID</label>
          <div class="flex gap-2">
            <select v-if="models.length && !manualModel" id="model-id" v-model="form.model" class="select min-w-0 flex-1" required>
              <option v-if="form.model && !models.some(item => item.id === form.model)" :value="form.model">{{ form.model }}</option>
              <option v-for="model in models" :key="model.id" :value="model.id">{{ model.name === model.id ? model.id : `${model.id} · ${model.name}` }}</option>
            </select>
            <input v-else id="model-id" v-model.trim="form.model" class="input min-w-0 flex-1" required>
            <button type="button" class="btn" @click="action('models')">抓取模型</button>
          </div>
          <button v-if="models.length" type="button" class="link link-primary justify-self-start text-sm" @click="manualModel = !manualModel">{{ manualModel ? '从列表选择' : '手动输入模型 ID' }}</button>
          <label class="field-label">模型显示名称<input v-model.trim="form.modelName" class="input w-full" maxlength="100" placeholder="留空时使用模型 ID"></label>
          <p v-if="modelHint" class="text-base-content/65">{{ modelHint }}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="field-label">上下文窗口（tokens）<input v-model.number="form.maxContext" class="input w-full" type="number" min="1" required></label>
            <label class="field-label">最大输出（tokens）<input v-model.number="form.maxTokens" class="input w-full" type="number" min="1" required></label>
            <label class="flex items-center gap-2 sm:pt-6"><input type="checkbox" class="checkbox checkbox-primary checkbox-sm" :checked="thinking" @change="toggleThinking">启用推理等级</label>
            <label class="flex items-center gap-2 sm:pt-6"><input v-model="form.multimodal" type="checkbox" class="checkbox checkbox-primary checkbox-sm">支持图片输入</label>
          </div>
          <div v-if="thinking" class="grid gap-3">
            <label class="field-label">默认思考强度<select v-model="form.reasoning" class="select w-full"><option v-for="level in enabledLevels" :key="level" :value="level">{{ level }}</option></select></label>
            <div class="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
              <span>档位</span><span>API 参数值</span>
              <template v-for="level in levels" :key="level">
                <label class="flex items-center gap-2"><input class="checkbox checkbox-sm" type="checkbox" :checked="Object.hasOwn(form.efforts, level)" @change="toggleLevel(level)">{{ level }}</label>
                <input v-if="Object.hasOwn(form.efforts, level)" class="input input-sm w-full" :aria-label="level + ' API 参数值'" :value="form.efforts[level]" :readonly="form.protocol === 'google-generative-ai'" :required="level !== 'off'" maxlength="128" @input="form.efforts[level] = ($event.target as HTMLInputElement).value || null">
                <span v-else class="opacity-50">—</span>
              </template>
            </div>
          </div>
        </section>
        <details ref="advanced" class="rounded-box border border-base-300 p-4">
          <summary class="cursor-pointer font-semibold">请求与重试</summary>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <label class="field-label">请求超时（秒）<input v-model.number="form.timeoutSeconds" class="input w-full" type="number" min="1" max="2147483" required></label>
            <label class="field-label">流空闲超时（毫秒）<input v-model.number="form.options.streamIdleTimeoutMs" class="input w-full" type="number" min="1" required></label>
            <label class="field-label">缓存保留<select v-model="form.options.cacheRetention" class="select w-full"><option value="none">关闭</option><option value="short">短期</option><option value="long">长期</option></select></label>
            <label v-if="aiProvider(form.protocol).api === 'openai-completions'" class="field-label">最大输出字段<select v-model="form.options.maxTokensField" class="select w-full"><option :value="undefined">自动</option><option>max_tokens</option><option>max_completion_tokens</option></select></label>
            <label class="field-label">重试策略<select v-model="form.options.retryPolicy.mode" class="select w-full"><option value="normal">常规</option><option value="always">始终重试</option></select></label>
            <label v-if="form.options.retryPolicy.mode === 'normal'" class="field-label">最大重试次数<input v-model.number="form.options.retryPolicy.maxRetries" class="input w-full" type="number" min="0" required></label>
            <label v-if="form.options.retryPolicy.mode === 'normal'" class="field-label sm:col-span-2">可重试错误码（逗号分隔）<textarea v-model="form.retryCodes" class="textarea w-full" rows="2" required></textarea></label>
            <label class="field-label">初始延迟（毫秒）<input v-model.number="form.options.retryPolicy.backoff.initialDelayMs" class="input w-full" type="number" min="1" required></label>
            <label class="field-label">最大延迟（毫秒）<input v-model.number="form.options.retryPolicy.backoff.maxDelayMs" class="input w-full" type="number" min="1" required></label>
            <label class="field-label">抖动比例<input v-model.number="form.options.retryPolicy.backoff.jitterRatio" class="input w-full" type="number" min="0" max="1" step="any" required></label>
          </div>
        </details>
      </fieldset>
      <p v-if="formError" class="alert alert-error alert-soft mt-3" role="alert">{{ formError }}</p>
      <p v-if="confirmingDelete" class="mt-4 text-error" role="alert">确定删除此模型？正在使用它的会话配置需要先切换模型。</p>
      <div class="modal-action"><button v-if="confirmingDelete" type="button" class="btn btn-error mr-auto" :disabled="busy" @click="action('delete', editingId)">确认删除</button><button type="button" class="btn" :disabled="busy" @click="confirmingDelete = false; dialog?.close()">取消</button><button v-if="!confirmingDelete" type="button" class="btn" :disabled="busy" @click="action('test')">{{ connected ? '已连通 · 重新测试' : '测试连接' }}</button><button v-if="!confirmingDelete" type="submit" class="btn btn-primary" :disabled="busy">保存</button></div>
    </form>
  </dialog>
</template>

