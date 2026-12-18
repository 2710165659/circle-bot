<script setup lang="ts">
import { request } from '../api/request.js'
import { computed, ref, watch } from 'vue'
import type { TokenDay } from '../../../shared/ManagementStatus.js'

const props = defineProps<{ appId: string | null; days: TokenDay[] }>()
const dsh = ref<TokenDay[]>()
const failed = ref(false)
let loading = false
watch(() => props.days, async () => {
  if (!props.appId || loading) return
  loading = true
  try {
    dsh.value = await request<TokenDay[]>(`/api/dsh/tokens?appId=${encodeURIComponent(props.appId)}`)
    failed.value = false
  } catch { failed.value = true }
  finally { loading = false }
}, { immediate: true })
const sources = ['全部', '回复模型', 'DSH'] as const
const source = ref<typeof sources[number]>('全部')
function addUsage(a: Omit<TokenDay, 'date'>, b: TokenDay) {
  return {
    input: a.input + b.input, output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite,
    requests: a.requests + b.requests, total: a.total + b.total,
  }
}
const days = computed(() => {
  if (source.value === '回复模型' || !dsh.value) return props.days
  if (source.value === 'DSH') return dsh.value
  return props.days.map(day => {
    const other = dsh.value?.find(item => item.date === day.date)
    return other ? { date: day.date, ...addUsage(day, other) } : day
  })
})
const selected = ref('')
const series = [
  { key: 'input', label: '普通输入', color: '#426ee0' },
  { key: 'cacheRead', label: '缓存读取', color: '#30a79d' },
  { key: 'cacheWrite', label: '缓存写入', color: '#e9a84d' },
  { key: 'output', label: '输出', color: '#9163d7' },
] as const
const totals = computed(() => days.value.reduce(addUsage, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0, total: 0 }))
const active = computed(() => days.value.find(day => day.date === selected.value))
const stats = computed(() => active.value ?? totals.value)
const peak = computed(() => Math.max(1, ...days.value.map(day => day.total)))
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })
const number = new Intl.NumberFormat('zh-CN')
function label(day: TokenDay) {
  return day === days.value.at(-1) ? '今天' : day.date.slice(5).replace('-', '/')
}
</script>

<template>
  <section class="surface-panel p-5 sm:p-6">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">近七天 Token 用量</h2>
      <div v-if="appId && dsh" class="segmented" aria-label="用量来源">
        <button v-for="name in sources" :key="name" type="button" :aria-pressed="source === name" @click="source = name">{{ name }}</button>
      </div>
      <button v-if="active" type="button" class="text-xs text-primary cursor-pointer" @click="selected = ''">查看七天合计</button>
      <span v-else class="text-xs text-base-content/60">{{ dsh ? '' : '回复模型 · ' }}北京时间</span>
    </header>
    <p v-if="appId && failed" class="mt-2 text-xs text-base-content/70" role="status">DSH 用量暂时不可用{{ dsh ? '，显示上次获取的数据' : '，当前仅统计回复模型' }}。</p>
    <p v-else-if="appId && !dsh" class="mt-2 text-xs text-base-content/60" role="status">正在读取 DSH 用量…</p>
    <div class="usage-layout">
      <div>
        <p class="text-sm text-base-content/65">{{ active ? label(active) : '七天合计' }} · {{ number.format(stats.requests) }} 次请求</p>
        <strong class="block mt-1 text-3xl tracking-tight wrap-anywhere">{{ number.format(stats.total) }}</strong>
        <dl>
          <div v-for="item in series" :key="item.key">
            <dt><i :style="{ background: item.color }"></i>{{ item.label }}</dt>
            <dd>{{ number.format(stats[item.key]) }}</dd>
          </div>
        </dl>
      </div>
      <div class="plot">
        <button v-for="day in days" :key="day.date" type="button" :class="{ invisible: !totals.total }" :aria-pressed="active === day"
          :aria-label="`${day.date}，${day.total} Token`" @click="selected = active === day ? '' : day.date">
          <span class="column">
            <span class="bar" :style="{ height: `${day.total / peak * 100}%` }">
              <span v-for="item in series" :key="item.key" :style="{ flexGrow: day[item.key], background: item.color }"></span>
            </span>
            <span class="amount">{{ compact.format(day.total) }}</span>
          </span>
          <time :datetime="day.date">{{ label(day) }}</time>
        </button>
        <div v-if="!totals.total" class="empty">近七天暂无用量</div>
      </div>
    </div>
  </section>
</template>

<style scoped>
section { container-type: inline-size; font-variant-numeric: tabular-nums; }
.segmented button { font-weight: 600; }
.usage-layout { display: grid; grid-template-columns: minmax(13rem, 1fr) minmax(0, 2.3fr); align-items: center; gap: 2rem; margin-top: 1.25rem; }
dl { display: grid; gap: .65rem; margin-top: 1.25rem; font-size: .83rem; }
dl div, dt { display: flex; align-items: center; gap: .55rem; }
dt { color: #536680; }
i { width: .6rem; height: .6rem; border-radius: 3px; }
dd { margin-left: auto; font-weight: 600; }
.plot { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.plot button { cursor: pointer; color: #536680; font-size: .74rem; border-radius: .55rem; padding: 1.75rem 0 .4rem; }
.plot button:is(:hover, [aria-pressed=true]) { background: #eff5ff; color: var(--color-primary); font-weight: 600; }
.column { display: flex; flex-direction: column-reverse; align-items: center; height: 8.5rem; border-bottom: 1px solid #dde5f2; background: repeating-linear-gradient(to bottom, #edf1f7 0px 1px, transparent 1px 25%); }
.bar { display: flex; flex-direction: column-reverse; width: min(50%, 2.7rem); flex: none; overflow: hidden; border-radius: .35rem .35rem 0 0; }
.amount { margin-bottom: .3rem; white-space: nowrap; }
time { display: block; margin-top: .65rem; }
.empty { position: absolute; inset: 0; display: grid; place-items: center; background: #f7f9fc; border-radius: .6rem; font-size: .875rem; color: #62728b; }
@container (width < 43rem) {
  .usage-layout { grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
  dl { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem 1rem; }
  dl div { display: block; }
  dd { padding-left: 1.15rem; overflow-wrap: anywhere; }
  .plot button { font-size: clamp(.56rem, 3cqw, .75rem); }
}
</style>
