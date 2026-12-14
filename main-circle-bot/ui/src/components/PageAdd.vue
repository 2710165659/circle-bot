<script setup lang="ts">
import NavIcon from './NavIcon.vue'

defineProps<{ label: string; disabled?: boolean }>()
const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <Teleport defer to="#page-actions">
    <button type="button" class="btn btn-primary btn-sm" :aria-label="label" :disabled="disabled" @click="emit('click')">
      <NavIcon name="plus" /><span class="hidden sm:inline">{{ label }}</span>
    </button>
  </Teleport>
</template>
