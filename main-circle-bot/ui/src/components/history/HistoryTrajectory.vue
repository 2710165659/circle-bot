<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import type { TrajectoryContextEntry } from '../../../../shared/Trajectory.js'
import { messageTime } from './historyMessageDisplay.js'
import { contextRow } from './contextPresentation.js'
import ContextMessageContent from './ContextMessageContent.vue'

const props = defineProps<{ entries: TrajectoryContextEntry[]; contact: ConversationContact }>()
const rows = computed(() => props.entries.map(contextRow))
const expanded = reactive(new Set<number>())
function toggle(event: Event, index: number) {
  if ((event.currentTarget as HTMLDetailsElement).open) expanded.add(index)
  else expanded.delete(index)
}
</script>

<template>
  <ol class="context-list" aria-label="当前模型上下文">
    <li v-for="row in rows" :key="row.entry.index" class="context-row" :data-tone="row.tone">
      <details class="context-entry" @toggle="toggle($event, row.entry.index)">
        <summary class="context-heading">
          <span class="context-index">{{ String(row.entry.index + 1).padStart(2, '0') }}</span>
          <span class="context-marker" aria-hidden="true"></span>
          <span class="context-role">{{ row.label }}</span>
          <span v-if="row.status" class="context-status">{{ row.status }}</span>
          <span class="context-preview">{{ row.preview }}</span>
          <time :datetime="row.entry.timestamp">{{ messageTime(row.entry.timestamp) }}</time>
          <svg class="context-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
        </summary>
        <ContextMessageContent v-if="expanded.has(row.entry.index)" :row="row" :contact="contact" />
      </details>
    </li>
  </ol>
</template>

<style scoped>
.context-list { list-style: none; margin: 0; padding: 0; container-type: inline-size; }
.context-row { --context-accent: #526780; --context-tint: #f5f7fa; border-bottom: 1px solid var(--color-base-300); border-left: 3px solid transparent; }
.context-row[data-tone=user] { --context-accent: #335e9a; --context-tint: #f0f5fd; }
.context-row[data-tone=assistant] { --context-accent: #7c4a9e; --context-tint: #f8f3fc; }
.context-row[data-tone=call] { --context-accent: #166c87; --context-tint: #eff8fb; }
.context-row[data-tone=result] { --context-accent: #287459; --context-tint: #eff8f3; }
.context-row[data-tone=system] { --context-accent: #8a622a; --context-tint: #fcf7ee; }
.context-row[data-tone=running] { --context-accent: #9b6315; --context-tint: #fff7e8; }
.context-row[data-tone=error] { --context-accent: #ba4050; --context-tint: #fff1f2; }
.context-row:has(> details[open]) { border-left-color: var(--context-accent); background: var(--context-tint); }
.context-heading { display: flex; align-items: center; gap: 10px; padding: 14px 16px; cursor: pointer; min-height: 54px; list-style: none; }
.context-heading::-webkit-details-marker { display: none; }
.context-heading:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.context-heading:hover { background: var(--context-tint); }
.context-index { color: #7f8ea1; width: 24px; flex: none; font-size: .72rem; font-variant-numeric: tabular-nums; }
.context-marker { background: var(--context-accent); width: 6px; height: 6px; border-radius: 50%; flex: none; }
.context-role { color: var(--context-accent); flex: none; font-size: .78rem; font-weight: 650; }
.context-status { color: var(--context-accent); border: 1px solid color-mix(in srgb, var(--context-accent) 22%, transparent); border-radius: 4px; padding: 1px 5px; font-size: .65rem; white-space: nowrap; }
.context-preview { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .82rem; color: #465b73; }
time { flex: none; font-size: .68rem; color: #708197; font-variant-numeric: tabular-nums; }
.context-chevron { width: 14px; height: 14px; flex: none; color: #708197; }
details[open] > summary .context-chevron { transform: rotate(90deg); }
@container (width < 700px) { .context-heading { flex-wrap: wrap; gap: 8px; padding: 12px; } time { margin-left: auto; } .context-preview { flex-basis: calc(100% - 24px); order: 1; padding-left: 38px; } .context-chevron { order: 2; } }
</style>
