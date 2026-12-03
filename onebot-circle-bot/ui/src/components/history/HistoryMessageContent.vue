<script setup lang="ts">
import { computed, ref } from 'vue'
import type { HistoryMessage } from '../../../../shared/LiveMessage.js'
import { messageText } from './historyMessageDisplay.js'

const props = defineProps<{ message: HistoryMessage; compactQuote?: boolean }>()
const broken = ref(new Set<string>())
const text = computed(() => messageText(props.message))

function fileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 ** 2).toFixed(1)} MB`
}
</script>

<template>
  <p v-if="message.recalled" class="text-sm text-base-content/65">消息已撤回</p>
  <template v-else>
    <blockquote v-if="message.quote" class="chat-quote">
      <strong>{{ message.quote.author ?? '引用消息' }}</strong>
      <p v-if="message.quote.text" class="whitespace-pre-wrap" :class="{ 'line-clamp-3': compactQuote }">{{ message.quote.text }}</p>
      <p v-if="message.quote.attachments?.length" :class="{ 'line-clamp-2': compactQuote }">{{ message.quote.attachments.map(file => file.name).join('、') }}</p>
      <p v-if="message.quote.unavailable">暂无原消息内容</p>
    </blockquote>
    <p v-if="text" class="history-message-text whitespace-pre-wrap">{{ text }}</p>
    <ul v-if="message.attachments.length" class="chat-files">
      <li v-for="(file, index) in message.attachments" :key="index">
        <a v-if="file.image && file.url && !broken.has(file.url)" :href="file.url" target="_blank" rel="noopener noreferrer" class="block w-fit max-w-full">
          <img :src="file.url" :alt="file.name" class="max-h-64 max-w-full rounded-lg object-contain" @error="broken.add(file.url)">
        </a>
        <component :is="file.url ? 'a' : 'div'" v-else :href="file.url" :target="file.url ? '_blank' : undefined" :rel="file.url ? 'noopener noreferrer' : undefined" class="chat-file">
          <svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6" /></svg>
          <span class="min-w-0"><strong class="block wrap-anywhere">{{ file.name }}</strong><span class="text-xs text-base-content/65">{{ file.image ? '图片附件' : '文件附件' }}<template v-if="file.size"> · {{ fileSize(file.size) }}</template></span></span>
        </component>
      </li>
    </ul>
    <p v-if="!text && !message.attachments.length && !message.quote" class="text-sm text-base-content/65">暂无可展示内容</p>
  </template>
</template>
