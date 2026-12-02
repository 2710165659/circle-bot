<script setup lang="ts">
import type { UserGroup } from '../types/settings.js'

defineProps<{ groups: UserGroup[]; selected: string[]; label: string; pending: (groupId: string) => boolean }>()
const emit = defineEmits<{ change: [id: string, checked: boolean] }>()
</script>

<template>
  <div class="group-options" :aria-label="`${label}生效的用户组`" role="group">
    <label v-for="group in groups" :key="group.id" class="group-option" :class="{ 'group-option-active': selected.includes(group.id) }">
      <input type="checkbox" class="checkbox checkbox-primary checkbox-xs" :aria-label="`${label} ${group.name}`" :checked="selected.includes(group.id)" :disabled="pending(group.id)" @change="emit('change', group.id, ($event.currentTarget as HTMLInputElement).checked)">
      <span>{{ group.name }}</span>
    </label>
  </div>
</template>
