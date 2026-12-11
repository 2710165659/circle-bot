<script setup lang="ts">
import type { ContextRow } from './contextPresentation.js'
import { formatted } from './contextPresentation.js'

defineProps<{ row: ContextRow }>()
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
    <details v-if="row.tools.length" class="context-fold tool-definitions">
      <summary>工具定义 <span>{{ row.tools.length }}</span></summary>
      <div class="tool-definition-list">
        <details v-for="(tool, index) in row.tools" :key="index" class="context-fold">
          <summary><code>{{ tool.name }}</code></summary>
          <p v-if="tool.description" class="context-prose">{{ tool.description }}</p>
          <pre class="context-code">{{ formatted(tool.parameters) }}</pre>
        </details>
      </div>
    </details>
    <details class="context-fold context-raw">
      <summary>原始消息</summary>
      <pre class="context-code">{{ formatted(row.entry.content) }}</pre>
    </details>
  </div>
</template>

<style scoped>
.context-content { display: grid; gap: 16px; padding: 4px 20px 20px 74px; }
.context-meta { font-size: .75rem; color: #60738a; overflow-wrap: anywhere; }
h3 { margin: 0 0 8px; color: #566b83; font-size: .75rem; font-weight: 600; }
.context-prose { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: .875rem; line-height: 1.8; color: var(--color-base-content); }
.context-code { margin-top: 8px; overflow: auto; border: 1px solid var(--color-base-300); border-radius: 8px; background: var(--color-base-100); padding: 12px 14px; font-size: .75rem; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
summary { width: fit-content; cursor: pointer; font-size: .75rem; font-weight: 600; color: #526981; padding: 3px 0; }
summary:hover { color: var(--color-primary); }
summary:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 3px; }
summary span { margin-left: 5px; color: #74879b; font-variant-numeric: tabular-nums; }
.tool-definition-list { display: grid; gap: 12px; margin-top: 12px; border-left: 2px solid var(--color-base-300); padding-left: 16px; }
.context-raw { border-top: 1px solid var(--color-base-300); padding-top: 12px; }
@media (max-width: 640px) { .context-content { padding: 0 14px 18px; } }
</style>
