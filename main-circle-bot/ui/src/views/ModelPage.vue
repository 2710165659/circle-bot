<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { aiProvider, aiProviders } from '../../../shared/AIProviders.js'
import type { AIProtocol } from '../../../shared/AIProviders.js'
import { errorText, request } from '../api/request.js'
import SettingsPage from '../components/SettingsPage.vue'
import PageAdd from '../components/PageAdd.vue'

interface Entry { id: string; protocol: AIProtocol; model: string; name: string; baseUrl: string; hasApiKey: boolean; maxTokens: number; maxContext: number; temperature?: number; topP?: number; timeoutSeconds: number; reasoning: string; parameters: Record<string, unknown>; multimodal?: boolean }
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
const connected = ref(false)
const confirmingDelete = ref(false)
const form = reactive({ protocol: 'openai-completions' as AIProtocol, baseUrl: String(aiProviders[0].baseUrl), model: '', name: '', apiKey: '', maxTokens: 10_000, maxContext: 1_000_000, temperature: '', topP: '', timeoutSeconds: 60, reasoning: 'off', parameters: '', multimodal: false })
const editing = computed(() => !!editingId.value)

async function load() {
  try { const result = await request<{ entries: Entry[] }>('/api/ai'); entries.value = result.entries; loaded.value = true }
  catch (cause) { error.value = errorText(cause) }
}
onMounted(load)

function open(current?: Entry) {
  editingId.value = current?.id ?? ''
  Object.assign(form, { protocol: current?.protocol ?? 'openai-completions', baseUrl: current?.baseUrl ?? String(aiProviders[0].baseUrl), model: current?.model ?? '', name: current?.name ?? '', apiKey: '', maxTokens: current?.maxTokens ?? 10_000, maxContext: current?.maxContext ?? (/gpt/i.test(current?.model ?? '') ? 256_000 : 1_000_000), temperature: current?.temperature?.toString() ?? '', topP: current?.topP?.toString() ?? '', timeoutSeconds: current?.timeoutSeconds ?? 60, reasoning: current?.reasoning ?? 'off', parameters: current && Object.keys(current.parameters).length ? JSON.stringify(current.parameters, null, 2) : '', multimodal: current?.multimodal ?? false })
  models.value = []; formError.value = ''; modelHint.value = ''; connected.value = false
  confirmingDelete.value = false
  if (advanced.value) advanced.value.open = false
  dialog.value?.showModal()
}

function choose(protocol: AIProtocol) { form.protocol = protocol; form.baseUrl = aiProvider(protocol).baseUrl; form.model = ''; models.value = []; modelHint.value = '' }
function payload() {
  let parameters: unknown
  try { parameters = form.parameters.trim() ? JSON.parse(form.parameters) : {} } catch { throw new Error('自定义参数需要填写有效的 JSON 对象。') }
  return { ...form, id: editingId.value || undefined, parameters, temperature: form.temperature === '' ? undefined : Number(form.temperature), topP: form.topP === '' ? undefined : Number(form.topP) }
}
async function action(mode: 'save' | 'test' | 'models' | 'delete', id?: string) {
  if (busy.value) return
  busy.value = true; formError.value = ''
  try {
    if (mode === 'models') {
      const result = await request<{ models: { id: string; name: string }[] }>('/api/ai/models', payload())
      models.value = result.models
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
          <div class="min-w-0 flex-1"><h2 class="font-semibold">{{ entry.name || aiProvider(entry.protocol).name }}</h2><p>{{ entry.model }}</p><p class="truncate text-sm text-base-content/65" :title="entry.baseUrl">{{ entry.baseUrl }}</p></div>
          <div class="ml-auto flex shrink-0 gap-2"><button class="btn" :disabled="busy" @click="open(entry)">编辑</button><button class="btn btn-ghost text-error" :disabled="busy" @click="open(entry); confirmingDelete = true">删除</button></div>
        </div>
      </article>
    </div>
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="ai-dialog-title" @close="form.apiKey = ''" @cancel="busy && $event.preventDefault()">
    <form class="modal-box max-w-xl" @submit.prevent="action('save')">
      <div class="flex items-center justify-between"><h2 id="ai-dialog-title" class="text-lg font-semibold">{{ editing ? '编辑模型' : '添加模型' }}</h2><button type="button" class="btn btn-ghost btn-sm btn-square" aria-label="关闭" :disabled="busy" @click="dialog?.close()">×</button></div>
      <fieldset class="fieldset mt-3 gap-2" :disabled="busy">
        <label class="label">名称</label><input v-model.trim="form.name" class="input input-sm w-full" maxlength="100" placeholder="AI 配置名称" required>
        <label class="label">模型</label><div class="flex gap-2"><input v-model.trim="form.model" class="input input-sm min-w-0 flex-1" list="ai-model-options" required><button type="button" class="btn btn-sm" @click="action('models')">抓取</button></div>
        <datalist id="ai-model-options"><option v-for="model in models" :key="model.id" :value="model.id" :label="model.name"></option></datalist><p v-if="modelHint" class="text-sm text-base-content/65">{{ modelHint }}</p>
        <span class="label">供应商 / API 协议</span>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="供应商与 API 协议"><label v-for="item in aiProviders" :key="item.id" class="btn btn-sm h-auto min-h-9 justify-start whitespace-normal px-2 py-1 text-left text-xs" :class="form.protocol === item.id ? 'btn-primary btn-soft' : ''"><input class="radio radio-xs" type="radio" name="ai-provider" :value="item.id" :checked="form.protocol === item.id" @change="choose(item.id)"><img :src="`/assets/providers/${item.icon}.png`" class="size-4 object-contain" alt="">{{ item.name }}</label></div>
        <label class="label">API 地址</label><input v-model.trim="form.baseUrl" type="url" class="input input-sm w-full" required>
        <label class="label">API Key</label><input v-model="form.apiKey" type="password" class="input input-sm w-full" autocomplete="new-password" :placeholder="editing && entries.find(item => item.id === editingId)?.hasApiKey ? '留空保留已保存的密钥' : undefined">
        <label class="flex items-center gap-2 py-2 text-sm"><input v-model="form.multimodal" type="checkbox" class="checkbox checkbox-primary checkbox-sm">多模态（读取图片）</label>
        <details ref="advanced" class="collapse collapse-arrow mt-2 border border-base-300"><summary class="collapse-title min-h-0 py-2 text-sm font-semibold">高级参数</summary><div class="collapse-content grid gap-2 sm:grid-cols-2"><label class="grid gap-1">最大输出 tokens<input v-model.number="form.maxTokens" class="input input-sm" type="number" min="1" required></label><label class="grid gap-1">最大上下文 tokens<input v-model.number="form.maxContext" class="input input-sm" type="number" min="1" max="1000000" required></label><label class="grid gap-1">Temperature<input v-model="form.temperature" class="input input-sm" type="number" min="0" max="2" step="any"></label><label class="grid gap-1">Top P<input v-model="form.topP" class="input input-sm" type="number" min="0" max="1" step="any"></label><label class="grid gap-1">思考强度<select v-model="form.reasoning" class="select select-sm"><option value="off">默认</option><option value="low">低</option><option value="medium">中</option><option value="high">高</option></select></label><label class="grid gap-1">超时（秒）<input v-model.number="form.timeoutSeconds" class="input input-sm" type="number" min="1" max="600" required></label><label class="grid gap-1 sm:col-span-2">自定义参数（JSON）<textarea v-model="form.parameters" class="textarea w-full font-mono" rows="3"></textarea></label></div></details>
      </fieldset>
      <p v-if="formError" class="alert alert-error alert-soft mt-3" role="alert">{{ formError }}</p>
      <p v-if="confirmingDelete" class="mt-4 text-error" role="alert">确定删除此模型？正在使用它的会话配置需要先切换模型。</p>
      <div class="modal-action"><button v-if="confirmingDelete" type="button" class="btn btn-error mr-auto" :disabled="busy" @click="action('delete', editingId)">确认删除</button><button type="button" class="btn" :disabled="busy" @click="confirmingDelete = false; dialog?.close()">取消</button><button v-if="!confirmingDelete" type="button" class="btn" :disabled="busy" @click="action('test')">{{ connected ? '已连通 · 重新测试' : '测试连接' }}</button><button v-if="!confirmingDelete" type="submit" class="btn btn-primary" :disabled="busy">保存</button></div>
    </form>
  </dialog>
</template>

