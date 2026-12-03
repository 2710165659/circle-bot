<script setup lang="ts">
import type { HistoryMessage } from '../../../../shared/LiveMessage.js'
import ContactAvatar from '../groups/ContactAvatar.vue'
import { ref } from 'vue'

const props = defineProps<{ message: HistoryMessage }>()
const broken = ref(new Set<string>())
const date = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
function time() {
  const stamp = Date.parse(props.message.timestamp)
  return Number.isFinite(stamp) ? date.format(stamp) : ''
}
function fileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 ** 2).toFixed(1)} MB`
}
</script>

<template>
  <li class="chat-entry" :class="{ 'chat-entry-sent': message.direction === 'sent' }">
    <ContactAvatar :contact="{ id: message.sender, kind: 'private', name: message.nickname, avatar: message.avatar }" />
    <div class="chat-content">
      <div class="chat-byline"><span class="wrap-anywhere">{{ message.nickname }}</span><time :datetime="message.timestamp">{{ time() }}</time></div>
      <div class="chat-bubble-body">
        <p v-if="message.recalled" class="text-sm text-base-content/65">消息已撤回</p>
        <template v-else>
          <blockquote v-if="message.quote" class="chat-quote">
            <strong>{{ message.quote.author ?? '引用消息' }}</strong>
            <p v-if="message.quote.text" class="line-clamp-3 whitespace-pre-wrap">{{ message.quote.text }}</p>
          </blockquote>
          <p v-if="message.text.trim() && !(message.direction === 'sent' && message.attachments.length && /^\[(图片|文件)\]/.test(message.text))" class="whitespace-pre-wrap">{{ message.text }}</p>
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
          <p v-if="!message.text.trim() && !message.attachments.length && !message.quote" class="text-sm text-base-content/65">暂无可展示内容</p>
        </template>
      </div>
    </div>
  </li>
</template>
