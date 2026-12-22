<script setup lang="ts">
import { ref } from 'vue'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import type { ContextRow } from './contextPresentation.js'
import { formatted } from './contextPresentation.js'
import ContextImage from './ContextImage.vue'

const props = defineProps<{ row: ContextRow; contact: ConversationContact }>()
const showRaw = ref(false)
function imagePath(id: string) {
  const { kind, id: target } = props.contact
  return '/api/trajectory/image?' + new URLSearchParams({ kind, target, index: String(props.row.entry.index), id })
}
</script>

<template>
  <div class="context-content">
    <p v-if="row.meta.length" class="context-meta">{{ row.meta.join('　·　') }}</p>
    <template v-for="(section, index) in row.sections" :key="index">
      <details v-if="section.folded" class="context-fold">
        <summary>{{ section.label }}</summary>
        <pre v-if="section.code" class="context-code">{{ section.text }}</pre>
        <p v-else class="context-prose">{{ section.text }}</p>
      </details>
      <section v-else class="context-section">
        <h3>{{ section.label }}</h3>
        <pre v-if="section.code" class="context-code">{{ section.text }}</pre>
        <p v-else class="context-prose">{{ section.text }}</p>
      </section>
    </template>
    <ul v-if="row.entry.images?.length" class="flex flex-wrap gap-3">
      <li v-for="(id, index) in row.entry.images" :key="index" class="min-w-0 max-w-full">
        <ContextImage :path="imagePath(id)" :label="`图片 ${index + 1}`" />
      </li>
    </ul>
    <details class="context-fold context-raw" @toggle="showRaw = ($event.currentTarget as HTMLDetailsElement).open">
      <summary>原始消息</summary>
      <pre v-if="showRaw" class="context-code">{{ formatted(row.entry.content) }}</pre>
    </details>
  </div>
</template>

<style scoped>
.context-content { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 4px 20px 20px 74px; }
.context-meta { font-size: .75rem; color: #60738a; overflow-wrap: anywhere; }
h3 { margin: 0 0 8px; color: #566b83; font-size: .75rem; font-weight: 600; }
.context-prose { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: .875rem; line-height: 1.8; color: var(--color-base-content); }
.context-code { margin-top: 8px; overflow: auto; border: 1px solid var(--color-base-300); border-radius: 8px; background: var(--color-base-100); padding: 12px 14px; font-size: .75rem; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
summary { width: fit-content; cursor: pointer; font-size: .75rem; font-weight: 600; color: #526981; padding: 3px 0; }
summary:hover { color: var(--color-primary); }
summary:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 3px; }
summary span { margin-left: 5px; color: #74879b; font-variant-numeric: tabular-nums; }
.context-raw { border-top: 1px solid var(--color-base-300); padding-top: 12px; }
@media (max-width: 640px) { .context-content { padding: 0 14px 18px; } }
</style>
