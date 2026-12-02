<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { LiveMessage } from '../../../shared/LiveMessage.js'
import { cachedAvatar } from '../utils/avatarCache.js'
import { errorText, request } from '../api/request.js'
const entries = ref<LiveMessage[]>([])
const kind = defineModel<'group' | 'private'>('kind', { required: true })
const loading = ref(true)
const error = ref('')
const log = ref<HTMLElement>()
const avatars = ref<Record<string, string>>({})
const broken = ref<Record<string, boolean>>({})
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', hour12: false })
let following = true
let requestId = 0
let running = false
let timer: ReturnType<typeof setInterval>

function avatarKey(message: LiveMessage) {
  return message.sender ? `account:${message.sender}` : `avatar:${message.avatar ?? ''}`
}
function date(value: string) {
  const stamp = Date.parse(value)
  return Number.isFinite(stamp) ? time.format(stamp) : '—'
}
function scroll() { if (following && log.value) log.value.scrollTop = log.value.scrollHeight }
function trackScroll() {
  if (log.value) following = log.value.scrollHeight - log.value.scrollTop - log.value.clientHeight < 36
}
async function load() {
  const id = ++requestId
  running = true
  try {
    const { messages } = await request<{ messages: LiveMessage[] }>(`/api/messages?kind=${kind.value}`)
    if (id !== requestId) return
    entries.value = messages
    error.value = ''
    for (const message of messages) {
      const key = avatarKey(message)
      if (!avatars.value[key]) void cachedAvatar(key, message.avatar).then(url => { if (url) avatars.value[key] = url })
    }
    await nextTick()
    scroll()
  } catch (cause) { if (id === requestId) error.value = errorText(cause) }
  finally { if (id === requestId) { running = false; loading.value = false } }
}
watch(kind, () => { entries.value = []; loading.value = true; following = true; void load() })
onMounted(() => { void load(); timer = setInterval(() => { if (!document.hidden && !running) void load() }, 4000) })
onUnmounted(() => { requestId++; clearInterval(timer) })
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-4">
    <section class="card flex min-h-0 flex-1 flex-col border border-base-300 bg-base-100" aria-label="实时消息">
    <header class="flex items-center justify-between gap-3 border-b border-base-300 px-4 py-2">
      <div class="tabs tabs-box" aria-label="会话类型">
        <button v-for="option in [{ key: 'group', label: '群聊' }, { key: 'private', label: '私聊' }] as const" :key="option.key" class="tab" :class="{ 'tab-active': kind === option.key }" :aria-pressed="kind === option.key" @click="kind = option.key">{{ option.label }}</button>
      </div>
      <span class="text-sm text-base-content/65">{{ entries.length }} 条</span>
    </header>
    <div ref="log" tabindex="0" class="min-h-0 flex-1 overflow-y-auto" aria-label="消息日志" @scroll="trackScroll">
      <p v-if="!entries.length" class="p-10 text-center text-base-content/65" role="status">{{ error || (loading ? '正在读取消息' : kind === 'group' ? '暂无群聊消息' : '暂无私聊消息') }}</p>
      <ul v-else class="divide-y divide-base-300/60 p-2 sm:p-3">
        <li v-for="message in entries" :key="`${message.conversation}:${message.id}`" class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 px-2 py-2 text-sm sm:grid-cols-[9rem_auto_minmax(0,1fr)]" :title="kind === 'group' ? `群 OpenID ${message.conversation}\n用户 OpenID ${message.sender}` : `用户 OpenID ${message.sender}`">
          <time :datetime="message.timestamp" class="message-time col-start-2 row-start-1 text-xs text-base-content/60 sm:col-start-1">{{ date(message.timestamp) }}</time>
          <div class="message-avatar col-start-1 row-start-1 bg-base-300 text-xs sm:col-start-2"><img v-if="avatars[avatarKey(message)]" :src="avatars[avatarKey(message)]" alt="" @error="delete avatars[avatarKey(message)]"><span v-else>{{ message.nickname.slice(0,1) }}</span></div>
          <div class="col-start-2 row-start-2 grid min-w-0 grid-cols-[fit-content(45%)_minmax(0,1fr)] wrap-anywhere leading-6 sm:col-start-3 sm:row-start-1">
            <strong :title="message.sender">{{ message.nickname }}<template v-if="message.sender">（{{ message.sender.length > 12 ? `${message.sender.slice(0,6)}…${message.sender.slice(-4)}` : message.sender }}）</template>：</strong>
            <div class="min-w-0">
              <p class="whitespace-pre-wrap">{{ message.images.length ? message.text.replace(/<faceType=\d+(?:,[^<>]*)?>/g, '').trim() : message.text || '此消息无可预览的文本或图片。' }}</p>
              <a v-for="file in message.images" :key="file.url" :href="file.url" class="mt-1 block w-fit text-primary" target="_blank" rel="noopener noreferrer">
                <img v-if="!broken[file.url]" :src="file.url" :alt="file.label" class="max-h-48 max-w-full rounded-box" loading="lazy" @load="scroll" @error="broken[file.url] = true; scroll()"><span v-else>打开图片 · {{ file.label }}</span>
              </a>
            </div>
          </div>
        </li>
      </ul>
    </div>
    </section>
  </div>
</template>
