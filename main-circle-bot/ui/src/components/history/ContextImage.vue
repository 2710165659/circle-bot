<script setup lang="ts">
import { ref, watch } from 'vue'
import { errorText, fetchManagement } from '../../api/request.js'

const props = defineProps<{ path: string; label: string }>()
const src = ref('')
const error = ref('')
watch(() => props.path, async (path, _, onCleanup) => {
  const controller = new AbortController()
  error.value = ''
  onCleanup(() => {
    controller.abort()
    if (src.value) URL.revokeObjectURL(src.value)
    src.value = ''
  })
  try {
    const response = await fetchManagement(path, undefined, controller.signal)
    const blob = await response.blob()
    if (!controller.signal.aborted) src.value = URL.createObjectURL(blob)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = errorText(cause)
  }
}, { immediate: true })
</script>

<template>
  <p v-if="error" role="alert" class="text-xs text-error">{{ label }} · {{ error }}</p>
  <a v-else-if="src" :href="src" target="_blank" rel="noopener noreferrer" class="block w-fit max-w-full">
    <img :src="src" :alt="label" decoding="async" class="max-h-64 max-w-full rounded-lg object-contain" @error="error = '图片无法显示'">
    <span class="mt-1 block text-xs text-primary">{{ label }} · 查看原图</span>
  </a>
  <p v-else role="status" class="text-xs text-base-content/65">正在加载{{ label }}…</p>
</template>
