<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import ConsoleLayout from './layouts/ConsoleLayout.vue'
import McpPage from './views/McpPage.vue'
import ModelPage from './views/ModelPage.vue'
import StatusPage from './views/StatusPage.vue'
import MessagesPage from './views/MessagesPage.vue'
import SkillsPage from './views/SkillsPage.vue'
import ConversationDataPage from './views/ConversationDataPage.vue'
import BotConfigsPage from './views/BotConfigsPage.vue'
import type { ManagementOverview } from '../../shared/ManagementStatus.js'
import { cachedAvatar } from './utils/avatarCache.js'
import { errorText, request } from './api/request.js'
import { currentPage } from './router/navigation.js'

const page = ref(currentPage())
const drawer = ref(false)
const status = ref<ManagementOverview>()
const avatar = ref<string>()
const loading = ref(false)
const statusError = ref('')
const failure = ref('')
const authenticated = ref(false)
const mustChange = ref(false)
const passwordMode = ref(false)
const password = ref('')
const newPassword = ref('')
const passwordError = ref('')
const changingPassword = ref(false)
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
    const current = await request<ManagementOverview>(`/api/status${force ? '?refresh=1' : ''}`)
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
async function checkAuth() {
  try {
    const state = await request<{ authenticated: boolean; mustChange: boolean }>('/api/auth')
    authenticated.value = state.authenticated
    mustChange.value = state.mustChange
  } catch { authenticated.value = false }
}
async function login() {
  passwordError.value = ''
  try {
    const result = await request<{ token: string; mustChange: boolean }>('/api/login', { password: password.value })
    localStorage.setItem('management-token', result.token)
    password.value = ''
    await checkAuth()
    if (authenticated.value && !mustChange.value) await loadStatus(true)
  } catch (error) { passwordError.value = errorText(error) }
}
async function changePassword() {
  changingPassword.value = true
  passwordError.value = ''
  try {
    const result = await request<{ token: string }>('/api/password', { currentPassword: password.value, newPassword: newPassword.value })
    localStorage.setItem('management-token', result.token)
    password.value = ''; newPassword.value = ''; mustChange.value = false; passwordMode.value = false
    await loadStatus(true)
  } catch (error) { passwordError.value = errorText(error) }
  finally { changingPassword.value = false }
}
async function logout() {
  try { await request('/api/logout', {}) }
  catch (error) { showFailure(errorText(error)); return }
  localStorage.removeItem('management-token')
  authenticated.value = false; mustChange.value = false; passwordMode.value = false; password.value = ''; newPassword.value = ''
}
function cancelPasswordChange() {
  passwordMode.value = false
  passwordError.value = ''
  password.value = ''
  newPassword.value = ''
}
function escape(event: KeyboardEvent) { if (event.key === 'Escape') drawer.value = false }
watch(page, view => { if (view === 'status') void loadStatus() })
onMounted(() => {
  route(); void checkAuth().then(() => { if (authenticated.value && !mustChange.value) void loadStatus() })
  window.addEventListener('hashchange', route)
  window.addEventListener('keydown', escape)
  timer = setInterval(() => { if (!document.hidden) void checkAuth().then(() => { if (authenticated.value && !mustChange.value && page.value === 'status') void loadStatus() }) }, 4000)
})
onUnmounted(() => {
  clearInterval(timer); clearTimeout(toastTimer)
  window.removeEventListener('hashchange', route); window.removeEventListener('keydown', escape)
})
</script>

<template>
  <ConsoleLayout v-if="authenticated && !mustChange && !passwordMode" v-model="drawer" :page="page" :avatar="avatar" :authenticated="authenticated" @logout="logout" @change-password="passwordMode = true">
    <StatusPage v-if="page === 'status'" :status="status" :avatar="avatar" :loading="loading" :error="statusError" @refresh="loadStatus(true)" @changed="loadStatus(true)" @failure="showFailure" />
    <MessagesPage v-else-if="page === 'messages'" />
    <ModelPage v-else-if="page === 'ai'" @failure="showFailure" />
    <McpPage v-else-if="page === 'mcp'" />
    <SkillsPage v-else-if="page === 'skill'" />
    <BotConfigsPage v-else-if="page === 'bots'" />
    <ConversationDataPage v-else :page="page" />
  </ConsoleLayout>
  <main v-else class="grid min-h-dvh place-items-center bg-base-200 p-4">
    <form class="card w-full max-w-sm border border-base-300 bg-base-100 shadow-sm" @submit.prevent="mustChange || passwordMode ? changePassword() : login()">
      <div class="card-body gap-4">
        <h1 class="flex items-center gap-3 text-xl font-semibold"><img src="/logo.svg" alt="Circle Bot" class="size-10">{{ mustChange || passwordMode ? '修改管理密码' : '管理端登录' }}</h1>
        <label v-if="mustChange || passwordMode" class="grid gap-1 text-sm">当前密码<input v-model="password" class="input input-bordered" type="password" autocomplete="current-password" required></label>
        <label v-else class="grid gap-1 text-sm">密码<input v-model="password" class="input input-bordered" type="password" autocomplete="current-password" required></label>
        <label v-if="mustChange || passwordMode" class="grid gap-1 text-sm">新密码<input v-model="newPassword" class="input input-bordered" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
        <p v-if="passwordError" class="text-sm text-error" role="alert">{{ passwordError }}</p>
        <button class="btn btn-primary" type="submit" :disabled="changingPassword">{{ mustChange || passwordMode ? '保存新密码' : '登录' }}</button>
        <button v-if="passwordMode && !mustChange" class="btn btn-ghost" type="button" @click="cancelPasswordChange">返回管理页</button>
      </div>
    </form>
  </main>
  <div v-if="failure" class="toast toast-top toast-center z-30"><div class="alert alert-error" role="alert">{{ failure }}</div></div>
</template>
