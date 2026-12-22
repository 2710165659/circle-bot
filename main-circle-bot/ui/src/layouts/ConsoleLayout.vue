<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { errorText, request } from '../api/request.js'
import dshIcon from '../assets/dsh/favicon.svg'
import NavIcon from '../components/NavIcon.vue'
import { labels, navigation } from '../router/navigation.js'
import type { Page } from '../router/navigation.js'

const props = defineProps<{ page: Page; avatar?: string; authenticated?: boolean }>()
const section = computed(() => navigation.find(entry => entry.pages.some(item => item === props.page))!)
const main = ref<HTMLElement>()
watch(() => props.page, () => main.value?.scrollTo(0, 0))
const drawer = defineModel<boolean>({ required: true })
const emit = defineEmits<{ logout: []; changePassword: [] }>()
const openingDsh = ref(false)
const dshError = ref('')
async function openDsh() {
  if (openingDsh.value) return
  const opened = window.open('about:blank', '_blank')
  if (!opened) { dshError.value = '请允许浏览器打开新窗口后重试。'; return }
  opened.opener = null
  openingDsh.value = true
  dshError.value = ''
  try {
    const result = await request<{ url: string }>('/api/dsh/launch', {})
    opened.location.replace(new URL(result.url, location.origin).href)
  } catch (error) { opened.close(); dshError.value = errorText(error) }
  finally { openingDsh.value = false }
}
</script>

<template>
  <div class="drawer h-dvh lg:drawer-open">
    <input id="console-drawer" v-model="drawer" type="checkbox" class="drawer-toggle" aria-hidden="true" tabindex="-1">
    <div class="drawer-content flex min-h-0 min-w-0 flex-col bg-base-200">
      <a class="skip-link" href="#main-content">跳到主要内容</a>
      <header class="navbar min-h-16 shrink-0 gap-1 sm:gap-3 border-b border-base-300 bg-base-100 px-4 sm:px-7">
        <button type="button" class="btn btn-square btn-ghost btn-sm lg:hidden" aria-label="打开导航" aria-controls="sidebar" :aria-expanded="drawer" @click="drawer = !drawer"><NavIcon name="menu" /></button>
        <h1 class="shrink-0 font-semibold">{{ page === 'status' ? '运行概览' : section.title }}</h1>
        <div id="page-actions" class="ml-auto flex min-w-0 items-center gap-2"></div>
        <div v-if="authenticated" class="flex shrink-0 items-center gap-2">
          <div class="relative">
            <button type="button" class="btn btn-ghost btn-sm" aria-label="打开 DSH" title="打开 DSH" :disabled="openingDsh" :aria-describedby="dshError ? 'dsh-launch-error' : undefined" @click="openDsh">
              <span v-if="openingDsh" class="loading loading-spinner loading-sm" aria-hidden="true"></span>
              <img v-else :src="dshIcon" alt="" class="size-6"><span class="hidden sm:inline">DSH</span>
            </button>
            <p v-if="dshError" id="dsh-launch-error" role="alert" class="absolute right-0 top-full z-30 mt-2 w-64 rounded-box border border-error/25 bg-base-100 p-3 text-sm text-error shadow-lg">{{ dshError }}</p>
          </div>
          <span aria-hidden="true" class="h-5 border-l border-base-300"></span>
          <div class="dropdown dropdown-end">
            <button type="button" class="btn btn-ghost btn-circle" aria-label="账户菜单">
              <div v-if="avatar" class="avatar"><div class="w-8 rounded-full"><img :src="avatar" alt=""></div></div>
              <span v-else class="grid size-8 place-items-center rounded-full bg-base-200"><NavIcon name="person" /></span>
            </button>
            <ul class="menu dropdown-content z-30 mt-3 w-44 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg">
              <li><button type="button" @click="emit('changePassword')">修改密码</button></li>
              <li><button type="button" @click="emit('logout')">退出登录</button></li>
            </ul>
          </div>
        </div>
      </header>
      <main id="main-content" ref="main" class="min-h-0 flex-1 px-4 py-5 sm:px-7 sm:py-7"
        :class="[page === 'messages' ? 'overflow-hidden' : 'overflow-auto', { '[scrollbar-gutter:stable]': page === 'mcp' }]" tabindex="-1">
        <div class="mx-auto max-w-6xl" :class="{ 'h-full': page === 'messages' }">
          <nav v-if="section.pages.length > 1" class="section-tabs" :aria-label="section.title">
            <a v-for="item in section.pages" :key="item" :href="`#${item}`" :aria-current="item === page ? 'page' : undefined">{{ labels[item] }}</a>
          </nav>
          <slot />
        </div>
      </main>
    </div>
    <div class="drawer-side z-20">
      <label for="console-drawer" class="drawer-overlay" aria-label="关闭导航"></label>
      <aside id="sidebar" class="console-sidebar min-h-full w-56 p-4">
        <a href="#status" class="console-brand" @click="drawer = false"><img src="/logo.svg" alt="" class="size-9">Circle Bot</a>
        <nav aria-label="主导航">
          <ul class="menu console-menu w-full gap-1 p-0">
            <li v-for="entry in navigation" :key="entry.icon">
              <a :id="`nav-${entry.pages[0]}`" :href="`#${entry.pages[0]}`" :class="{ 'menu-active': section === entry }" :aria-current="section === entry ? 'page' : undefined" @click="drawer = false"><NavIcon :name="entry.icon" />{{ entry.title }}</a>
            </li>
          </ul>
        </nav>
      </aside>
    </div>
  </div>
</template>
