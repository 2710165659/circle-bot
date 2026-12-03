<script setup lang="ts">
const props = defineProps<{ name: 'status' | 'messages' | 'ai' | 'groups' | 'replies' | 'menu' | 'logo' | 'trajectory' }>()
const paths = {
  status: 'M3 12h4l3-7 4 14 3-7h4',
  messages: 'M4 4h16v12H9l-5 4V4zM8 9h8m-8 3.5h5',
  trajectory: 'M5 6h.01M5 12h.01M5 18h.01M9 6h10M9 12h10M9 18h10',
  ai: 'M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2 2m8.8 8.8 2 2m0-12.8-2 2m-8.8 8.8-2 2M9 9h6v6H9z',
  groups: 'M13 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-4-4m-5-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm5-4a4 4 0 0 1 0 8',
  replies: 'M5 6h14M5 12h14M5 18h14M9 4v4m6 2v4m-5 2v4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  logo: 'M20 10a8 8 0 1 0-3.2 8.4L21 20l-1.3-4.1A8 8 0 0 0 20 10ZM9 11h.01M14 11h.01',
}
</script>

<template>
  <svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[props.name]" /></svg>
</template>
