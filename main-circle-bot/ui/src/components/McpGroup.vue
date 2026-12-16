<script setup lang="ts">
import { ref, watch } from 'vue'
import NavIcon from './NavIcon.vue'

const props = defineProps<{ name: string; count: string; searching?: boolean }>()
const expanded = ref(!!props.searching)
watch(() => props.searching, active => { expanded.value = !!active })
</script>

<template>
  <article class="mcp-card">
    <header class="mcp-group-header">
      <slot name="select" />
      <button class="toggle-group" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
        <NavIcon name="arrow" />
        <span class="font-semibold wrap-anywhere">{{ name }}</span>
        <span class="shrink-0 text-xs font-normal text-base-content/65">{{ count }}</span>
      </button>
      <slot name="actions" />
    </header>
    <slot v-if="expanded" />
  </article>
</template>

<style scoped>
.mcp-card { min-width: 0; overflow: hidden; border: 1px solid var(--color-base-300); border-radius: 12px; background: var(--color-base-100); }
.mcp-group-header { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; padding: .8rem 1rem; }
.mcp-group-header:has([aria-expanded=true]) { background: #f6f9ff; border-bottom: 1px solid var(--color-base-300); }
.toggle-group { display: flex; align-items: center; gap: .65rem; min-width: 0; min-height: 2rem; flex: 1 1 9rem; cursor: pointer; text-align: left; }
.toggle-group:hover { color: var(--color-primary); }
.toggle-group svg { width: 1rem; color: #637b9c; }
.toggle-group[aria-expanded=true] svg { transform: rotate(90deg); }
</style>
