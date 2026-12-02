<script setup lang="ts">
import NavIcon from '../components/NavIcon.vue'
import { labels, sections, sectionTitle, standalone } from '../router/navigation.js'
import type { Page } from '../router/navigation.js'

defineProps<{ page: Page; account?: string; avatar?: string }>()
const drawer = defineModel<boolean>({ required: true })
</script>

<template>
  <div class="drawer h-dvh lg:drawer-open">
    <input id="console-drawer" v-model="drawer" type="checkbox" class="drawer-toggle" aria-hidden="true" tabindex="-1">
    <div class="drawer-content flex min-h-0 min-w-0 flex-col bg-base-200">
      <header class="navbar min-h-16 shrink-0 gap-3 border-b border-base-300 bg-base-100 px-4 sm:px-7">
        <button type="button" class="btn btn-square btn-ghost btn-sm lg:hidden" aria-label="打开导航" aria-controls="sidebar" :aria-expanded="drawer" @click="drawer = !drawer"><NavIcon name="menu" /></button>
        <div class="breadcrumbs min-w-0 text-sm"><ul><li class="text-base-content/65">{{ sectionTitle(page) ?? '管理台' }}</li><li><h1 class="font-semibold">{{ labels[page] }}</h1></li></ul></div>
        <div v-if="account" class="ml-auto flex min-w-0 items-center gap-2 text-sm">
          <div v-if="avatar" class="avatar"><div class="w-8 rounded-full"><img :src="avatar" alt=""></div></div>
          <span class="max-w-36 truncate sm:max-w-60">{{ account }}</span>
        </div>
      </header>
      <main class="min-h-0 flex-1 px-4 py-5 sm:px-7 sm:py-7" :class="page === 'messages' ? 'overflow-hidden' : 'overflow-auto'">
        <div class="mx-auto max-w-6xl" :class="{ 'h-full': page === 'messages' }"><slot /></div>
      </main>
    </div>
    <div class="drawer-side z-20">
      <label for="console-drawer" class="drawer-overlay" aria-label="关闭导航"></label>
      <aside id="sidebar" class="console-sidebar min-h-full w-60 p-4">
        <a href="#status" class="console-brand" @click="drawer = false"><span class="console-mark"><NavIcon name="logo" /></span>Circle Bot</a>
        <nav aria-label="主导航">
          <ul class="menu console-menu w-full gap-1 p-0">
            <li v-for="item in standalone" :key="item.page"><a :id="`nav-${item.page}`" :href="`#${item.page}`" :class="{ 'menu-active': page === item.page }" :aria-current="page === item.page ? 'page' : undefined" @click="drawer = false"><NavIcon :name="item.icon" />{{ labels[item.page] }}</a></li>
            <li v-for="section in sections" :key="section.title">
              <details open><summary><NavIcon :name="section.icon" />{{ section.title }}</summary>
                <ul><li v-for="item in section.pages" :key="item"><a :id="`nav-${item}`" :href="`#${item}`" :class="{ 'menu-active': page === item }" :aria-current="page === item ? 'page' : undefined" @click="drawer = false">{{ labels[item] }}</a></li></ul>
              </details>
            </li>
          </ul>
        </nav>
      </aside>
    </div>
  </div>
</template>
