<script setup lang="ts">
const props = defineProps<{ name: keyof typeof paths }>()
const paths = {
  memory: 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  refresh: 'M20 11a8 8 0 0 0-14-4L3 10m0-6v6h6m-5 3a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  logout: 'M10 4H5v16h5m-1-8h12m-5-5 5 5-5 5',
  arrow: 'm9 6 6 6-6 6',
  back: 'm15 6-6 6 6 6',
  plus: 'M5 12h14M12 5v14',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  send: 'm21 3-7 18-4-7-7-4 18-7ZM10 14 21 3',
  tools: 'M14 4a6 6 0 0 0-6 8l-5 5a3 3 0 0 0 4 4l5-5a6 6 0 0 0 8-7l-4 4-4-4 4-4Z',
  skill: 'M4 5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0 0 4h13V3M4 5v14M9 8h6M9 12h4',
  edit: 'm15 5 4 4M4 20l5-1L21 7l-4-4L5 15z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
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
