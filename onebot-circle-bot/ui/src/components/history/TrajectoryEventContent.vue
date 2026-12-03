<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import type { TrajectoryDetail, TrajectoryEvent } from '../../../../shared/Trajectory.js'
import { errorText, request } from '../../api/request.js'

const props = defineProps<{ event: TrajectoryEvent; contact: ConversationContact; label: string }>()
const detail = ref<TrajectoryDetail>()
const images = ref<string[]>([])
const error = ref('')

watch([() => props.event.id, () => props.event.durationMs, () => props.event.status], async ([id], _, onCleanup) => {
  let active = true
  const urls: string[] = []
  onCleanup(() => { active = false; urls.forEach(url => URL.revokeObjectURL(url)) })
  error.value = ''
  images.value = []
  const query = new URLSearchParams({ kind: props.contact.kind, target: props.contact.id, id: String(id) })
  try {
    const result = await request<TrajectoryDetail>(`/api/trajectory/event?${query}`)
    if (!active) return
    detail.value = result
    for (const image of result.images ?? []) {
      const data = Uint8Array.from(atob(image.data), char => char.charCodeAt(0))
      urls.push(URL.createObjectURL(new Blob([data], { type: image.mimeType })))
    }
    images.value = urls
  } catch (cause) {
    if (active) error.value = errorText(cause)
  }
}, { immediate: true })
</script>

<template>
  <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
  <p v-if="!detail && !error" class="text-sm text-base-content/65" role="status">正在读取事件详情…</p>
  <template v-if="detail">
    <dl class="space-y-3">
      <div v-for="(section, index) in detail.sections" :key="index">
        <dt :class="section.label === label ? 'sr-only' : 'mb-1 text-xs font-semibold text-base-content/70'">{{ section.label }}</dt>
        <dd v-if="section.code"><pre class="overflow-auto rounded-md border border-base-300 bg-base-100 p-3 text-xs whitespace-pre-wrap wrap-anywhere">{{ section.text }}</pre></dd>
        <dd v-else class="whitespace-pre-wrap wrap-anywhere">{{ event.kind === 'prompt' && !section.text ? '提示词已清空' : section.text }}</dd>
      </div>
    </dl>
    <ul v-if="images.length" class="mt-3 flex flex-wrap gap-2">
      <li v-for="(image, index) in images" :key="index"><img :src="image" :alt="`工具返回的图片 ${index + 1}`" class="max-h-64 max-w-full rounded-md object-contain"></li>
    </ul>
  </template>
</template>
