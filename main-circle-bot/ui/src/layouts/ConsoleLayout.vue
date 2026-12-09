<script setup lang="ts">
import NavIcon from '../components/NavIcon.vue'
import { labels, navigation, sectionTitle } from '../router/navigation.js'
import type { Page } from '../router/navigation.js'

defineProps<{ page: Page; account?: string; avatar?: string; authenticated?: boolean }>()
const drawer = defineModel<boolean>({ required: true })
const emit = defineEmits<{ logout: []; changePassword: [] }>()
</script>

<template>
  <div class="drawer h-dvh lg:drawer-open">
    <input id="console-drawer" v-model="drawer" type="checkbox" class="drawer-toggle" aria-hidden="true" tabindex="-1">
    <div class="drawer-content flex min-h-0 min-w-0 flex-col bg-base-200">
      <a class="skip-link" href="#main-content">跳到主要内容</a>
      <header class="navbar min-h-16 shrink-0 gap-3 border-b border-base-300 bg-base-100 px-4 sm:px-7">
        <button type="button" class="btn btn-square btn-ghost btn-sm lg:hidden" aria-label="打开导航" aria-controls="sidebar" :aria-expanded="drawer" @click="drawer = !drawer"><NavIcon name="menu" /></button>
        <div class="breadcrumbs min-w-0 text-sm"><ul><li class="text-base-content/65">{{ sectionTitle(page) ?? '管理台' }}</li><li><h1 class="font-semibold">{{ labels[page] }}</h1></li></ul></div>
        <div v-if="authenticated" class="dropdown dropdown-end ml-auto">
          <button type="button" class="btn btn-ghost btn-circle" aria-label="账户菜单">
            <div v-if="avatar" class="avatar"><div class="w-8 rounded-full"><img :src="avatar" alt=""></div></div>
            <span v-else class="avatar placeholder"><span class="w-8 rounded-full bg-base-300">A</span></span>
          </button>
          <ul class="menu dropdown-content z-30 mt-3 w-44 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg">
            <li><button type="button" @click="emit('changePassword')">修改密码</button></li>
            <li><button type="button" @click="emit('logout')">退出登录</button></li>
          </ul>
        </div>
      </header>
      <main id="main-content" class="min-h-0 flex-1 px-4 py-5 sm:px-7 sm:py-7" :class="page === 'messages' ? 'overflow-hidden' : 'overflow-auto'" tabindex="-1">
        <div class="mx-auto max-w-6xl" :class="{ 'h-full': page === 'messages' }"><slot /></div>
      </main>
    </div>
    <div class="drawer-side z-20">
      <label for="console-drawer" class="drawer-overlay" aria-label="关闭导航"></label>
      <aside id="sidebar" class="console-sidebar min-h-full w-60 p-4">
        <a href="#status" class="console-brand" @click="drawer = false"><span class="console-mark"><NavIcon name="logo" /></span>Circle Bot</a>
        <nav aria-label="主导航">
          <ul class="menu console-menu w-full gap-1 p-0">
            <li v-for="entry in navigation" :key="entry.icon">
              <a v-if="'page' in entry" :id="`nav-${entry.page}`" :href="`#${entry.page}`" :class="{ 'menu-active': page === entry.page }" :aria-current="page === entry.page ? 'page' : undefined" @click="drawer = false"><NavIcon :name="entry.icon" />{{ labels[entry.page] }}</a>
              <details v-else open><summary><NavIcon :name="entry.icon" />{{ entry.title }}</summary>
                <ul><li v-for="item in entry.pages" :key="item"><a :id="`nav-${item}`" :href="`#${item}`" :class="{ 'menu-active': page === item }" :aria-current="page === item ? 'page' : undefined" @click="drawer = false">{{ labels[item] }}</a></li></ul>
              </details>
            </li>
          </ul>
        </nav>
      </aside>
    </div>
  </div>
</template>
