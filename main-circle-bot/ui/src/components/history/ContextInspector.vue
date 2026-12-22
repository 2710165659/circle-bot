<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ContextPage, ContextView } from '../../../../shared/Trajectory.js'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import { contextRow, formatted } from './contextPresentation.js'
import HistoryTrajectory from './HistoryTrajectory.vue'

const props = defineProps<{ page: ContextPage; contact: ConversationContact; paging: boolean }>()
const emit = defineEmits<{ earlier: [] }>()
const mode = defineModel<ContextView>({ required: true })
const search = ref('')
const tools = computed(() => props.page.entries.filter(entry => entry.role === 'system').flatMap(entry => contextRow(entry).tools))
const matches = computed(() => tools.value.filter(tool => `${tool.name} ${tool.description ?? ''}`.toLowerCase().includes(search.value.trim().toLowerCase())))
const raw = computed(() => formatted(props.page.entries.map(entry => entry.content)))
</script>

<template>
  <div class="context-nav">
    <button :aria-pressed="mode === 'messages'" @click="mode = 'messages'">消息 {{ page.total }}</button>
    <button :aria-pressed="mode === 'tools'" @click="mode = 'tools'">工具定义 {{ page.toolCount }}</button>
    <button :aria-pressed="mode === 'raw'" @click="mode = 'raw'">完整 JSON</button>
  </div>
  <template v-if="mode === 'messages'">
    <div v-if="page.before" class="text-center">
      <button type="button" class="btn btn-sm btn-ghost my-2" :disabled="paging" @click="emit('earlier')">{{ paging ? '正在加载…' : '查看更早消息' }}</button>
    </div>
    <HistoryTrajectory :entries="page.entries" :contact="contact" />
  </template>
  <div v-else-if="mode === 'tools'" class="p-4">
    <input v-if="tools.length" v-model="search" type="search" class="input input-sm mb-3 w-full" placeholder="搜索工具名称或描述" aria-label="搜索工具名称或描述">
    <details v-for="tool in matches" :key="tool.name" class="border-b border-base-300 py-3">
      <summary class="cursor-pointer wrap-anywhere font-mono text-sm font-semibold text-primary">{{ tool.name }}</summary>
      <p class="mt-3 whitespace-pre-wrap wrap-anywhere text-sm leading-6">{{ tool.description }}</p>
      <pre>{{ formatted(tool.parameters) }}</pre>
    </details>
    <p v-if="!matches.length" class="text-sm text-base-content/65">{{ tools.length ? '没有匹配项' : '当前上下文中没有工具定义' }}</p>
  </div>
  <template v-else>
    <p v-if="page.entries.some(entry => entry.images?.length)" class="mx-4 mt-4 text-xs text-base-content/70">图片数据以编号代替，可在「消息」中展开对应记录查看。</p>
    <pre class="m-4">{{ raw }}</pre>
  </template>
</template>

<style scoped>
.context-nav { position: sticky; top: 0; z-index: 1; background: white; display: flex; flex-wrap: wrap; padding-inline: 1rem; gap: 1rem; border-bottom: 1px solid var(--color-base-300); }
.context-nav button { cursor: pointer; padding: .85rem 0; color: #576b87; border-bottom: 2px solid transparent; font-size: .8rem; }
.context-nav button[aria-pressed=true] { color: var(--color-primary); border-color: currentColor; font-weight: 600; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .78rem; padding: 1rem; background: #f5f8fc; border-radius: .6rem; margin-top: .75rem; line-height: 1.7; }
</style>
