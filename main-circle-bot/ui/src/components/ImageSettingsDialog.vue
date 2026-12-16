<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { ImageDraft, ImageSettings } from '../../../shared/imageGeneration.js'
import { errorText } from '../api/request.js'
import { saveImageSettings, testImageSettings } from '../api/settings.js'

const settings = defineModel<ImageSettings>({ required: true })
const dialog = ref<HTMLDialogElement>()
const draft = ref<ImageDraft>()
const busy = ref(false)
const error = ref('')
const prompt = ref('')
const preview = ref('')
const result = ref<HTMLElement>()

async function open() {
  const { baseUrl, model, size, quality } = settings.value
  draft.value = { baseUrl, model, size, quality, apiKey: '' }
  error.value = ''
  preview.value = ''
  prompt.value = '一只橘猫坐在窗台上，清晨的阳光，水彩插画'
  await nextTick()
  dialog.value?.showModal()
}
defineExpose({ open })

async function submit(action: 'test' | 'save' | 'clear') {
  if (busy.value || !draft.value) return
  busy.value = true
  error.value = ''
  preview.value = ''
  try {
    if (action === 'test') {
      preview.value = (await testImageSettings(draft.value, prompt.value)).preview
    } else {
      settings.value = await saveImageSettings(action === 'clear' ? { clear: true } : draft.value)
      dialog.value?.close()
    }
  } catch (cause) { error.value = errorText(cause) }
  finally {
    busy.value = false
    await nextTick()
    result.value?.scrollIntoView({ block: 'nearest' })
  }
}
</script>

<template>
  <dialog ref="dialog" class="modal" aria-labelledby="image-settings-title" @close="draft = undefined; preview = ''" @cancel="busy && $event.preventDefault()">
    <form v-if="draft" class="modal-box max-w-xl" @submit.prevent="submit('save')">
      <h2 id="image-settings-title" class="text-lg font-semibold">图片生成设置</h2>
      <fieldset class="grid min-w-0 gap-4 pt-4" :disabled="busy" @input="preview = ''; error = ''">
        <label class="field-label">Base URL<input v-model.trim="draft.baseUrl" type="url" class="input w-full" required placeholder="https://api.openai.com/v1">
          <span class="text-xs font-normal text-base-content/65">使用 OpenAI 兼容的 /images/generations 接口</span>
        </label>
        <label class="field-label">API Key<input v-model="draft.apiKey" type="password" class="input w-full" autocomplete="new-password" :placeholder="settings.hasApiKey && settings.baseUrl === draft.baseUrl ? '已保存，留空则保留现有密钥' : '生图服务 API Key'"></label>
        <label class="field-label">模型名称<input v-model.trim="draft.model" class="input w-full" required maxlength="200"></label>
        <div class="grid grid-cols-2 gap-3">
          <label class="field-label min-w-0">尺寸<input v-model.trim="draft.size" class="input w-full" placeholder="如 1024x1024"></label>
          <label class="field-label min-w-0">质量<select v-model="draft.quality" class="select w-full"><option value="">模型默认</option><option v-for="quality in ['auto', 'low', 'medium', 'high', 'standard', 'hd']" :key="quality">{{ quality }}</option></select></label>
        </div>
        <label class="field-label border-t border-base-300 pt-4">测试提示词<textarea v-model="prompt" class="textarea w-full" rows="2" maxlength="32000"></textarea></label>
        <button type="button" class="btn btn-sm btn-soft btn-primary justify-self-start" :disabled="!prompt.trim()" @click="submit('test')">生成测试图片</button>
      </fieldset>
      <div v-if="error || preview || busy" ref="result" class="mt-3 text-sm" aria-live="polite">
        <span v-if="busy" class="loading loading-spinner loading-sm"></span>
        <p v-else-if="error" class="text-error wrap-anywhere" role="alert">{{ error }}</p>
        <img v-else :src="preview" class="w-full h-56 rounded-lg bg-base-200 object-contain" alt="测试生图预览">
      </div>
      <div class="modal-action flex-wrap">
        <button v-if="settings.hasApiKey" class="btn btn-ghost text-error mr-auto" type="button" :disabled="busy" @click="submit('clear')">移除密钥</button>
        <button class="btn" type="button" :disabled="busy" @click="dialog?.close()">取消</button>
        <button class="btn btn-primary" :disabled="busy">保存</button>
      </div>
    </form>
  </dialog>
</template>
