<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import ConsoleLayout from './layouts/ConsoleLayout.vue'
import McpPage from './views/McpPage.vue'
import ModelPage from './views/ModelPage.vue'
import StatusPage from './views/StatusPage.vue'
import MessagesPage from './views/MessagesPage.vue'
import SkillsPage from './views/SkillsPage.vue'
import UserGroupsPage from './views/UserGroupsPage.vue'
import PromptsPage from './views/PromptsPage.vue'
import CommandsPage from './views/CommandsPage.vue'
import AvailableToolsPage from './views/AvailableToolsPage.vue'
import type { ManagementStatus } from '../../shared/ManagementStatus.js'
import { cachedAvatar } from './utils/avatarCache.js'
import { errorText, request } from './api/request.js'
import { currentPage } from './router/navigation.js'

const page = ref(currentPage())
const drawer = ref(false)
const messageKind = ref<'group' | 'private'>('group')
const status = ref<ManagementStatus>()
const avatar = ref<string>()
const loading = ref(false)
const statusError = ref('')
const failure = ref('')
let timer: ReturnType<typeof setInterval>
let toastTimer: ReturnType<typeof setTimeout>
let statusRequest = 0
function route() {
  page.value = currentPage()
  drawer.value = false
}
function showFailure(text: string) {
  clearTimeout(toastTimer)
  failure.value = text
  toastTimer = setTimeout(() => { failure.value = '' }, 3000)
}
async function loadStatus(force = false) {
  if (loading.value && !force) return
  const id = ++statusRequest
  loading.value = true
  try {
    const current = await request<ManagementStatus>(`/api/status${force ? '?refresh=1' : ''}`)
    if (id !== statusRequest) return
    if (current.account?.id !== status.value?.account?.id) avatar.value = undefined
    status.value = current
    statusError.value = ''
    if (current.account?.id && !avatar.value) {
      const source = await cachedAvatar(`account:${current.account.id}`, current.account.avatar)
      if (id === statusRequest) avatar.value = source
    }
  } catch (error) { if (id === statusRequest) statusError.value = errorText(error) }
  finally { if (id === statusRequest) loading.value = false }
}
function escape(event: KeyboardEvent) { if (event.key === 'Escape') drawer.value = false }
watch(page, view => { if (view === 'status') void loadStatus() })
onMounted(() => {
  route(); void loadStatus()
  window.addEventListener('hashchange', route)
  window.addEventListener('keydown', escape)
  timer = setInterval(() => { if (!document.hidden && page.value === 'status') void loadStatus() }, 4000)
})
onUnmounted(() => {
  clearInterval(timer); clearTimeout(toastTimer)
  window.removeEventListener('hashchange', route); window.removeEventListener('keydown', escape)
})
</script>

<template>
  <ConsoleLayout v-model="drawer" :page="page" :account="status?.account?.username" :avatar="avatar">
    <StatusPage v-if="page === 'status'" :status="status" :avatar="avatar" :loading="loading" :error="statusError" @refresh="loadStatus(true)" @changed="loadStatus(true)" @failure="showFailure" />
    <MessagesPage v-else-if="page === 'messages'" v-model:kind="messageKind" />
    <ModelPage v-else-if="page === 'ai'" @failure="showFailure" />
    <McpPage v-else-if="page === 'mcp'" />
    <SkillsPage v-else-if="page === 'skill'" />
    <UserGroupsPage v-else-if="page === 'groups'" />
    <PromptsPage v-else-if="page === 'prompts'" />
    <CommandsPage v-else-if="page === 'commands'" />
    <AvailableToolsPage v-else />
  </ConsoleLayout>
  <div v-if="failure" class="toast toast-top toast-center z-30"><div class="alert alert-error" role="alert">{{ failure }}</div></div>
</template>
