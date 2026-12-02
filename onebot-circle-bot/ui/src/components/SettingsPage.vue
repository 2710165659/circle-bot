<script setup lang="ts">
defineProps<{ error?: string; loading?: boolean }>()
</script>

<template>
  <div class="page-stack">
    <p v-if="error" class="alert alert-error alert-soft" role="alert">{{ error }}</p>
    <p v-if="loading && !error" class="surface-panel p-5 text-base-content/70" role="status">正在加载…</p>
    <slot />
  </div>
</template>
