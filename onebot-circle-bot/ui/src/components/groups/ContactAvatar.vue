<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import { cachedAvatar } from '../../utils/avatarCache.js'

const props = defineProps<{ contact: ConversationContact }>()
const avatar = ref<string>()
const initial = computed(() => Array.from(props.contact.name)[0] ?? '?')
watch(() => [props.contact.kind, props.contact.id, props.contact.avatar] as const, async ([kind, id, source], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  avatar.value = undefined
  const url = await cachedAvatar(`contact:${kind}:${id}:${source ?? ''}`, source)
  if (active) avatar.value = url
}, { immediate: true })
</script>

<template>
  <span class="contact-avatar" aria-hidden="true">
    <img v-if="avatar" :src="avatar" alt="" @error="avatar = undefined">
    <span v-else>{{ initial }}</span>
  </span>
</template>
