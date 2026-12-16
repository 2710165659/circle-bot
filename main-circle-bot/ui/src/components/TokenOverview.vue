<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TokenDay } from '../../../shared/ManagementStatus.js'

const props = defineProps<{ days: TokenDay[] }>()
const selected = ref('')
const series = [
  { key: 'input', label: '普通输入', color: '#426ee0' },
  { key: 'cacheRead', label: '缓存读取', color: '#30a79d' },
  { key: 'cacheWrite', label: '缓存写入', color: '#e9a84d' },
  { key: 'output', label: '输出', color: '#9163d7' },
] as const
const totals = computed(() => props.days.reduce((sum, day) => ({
  input: sum.input + day.input, output: sum.output + day.output,
  cacheRead: sum.cacheRead + day.cacheRead, cacheWrite: sum.cacheWrite + day.cacheWrite,
  requests: sum.requests + day.requests, total: sum.total + day.total,
}), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0, total: 0 }))
const active = computed(() => props.days.find(day => day.date === selected.value))
const stats = computed(() => active.value ?? totals.value)
const peak = computed(() => Math.max(1, ...props.days.map(day => day.total)))
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })
const number = new Intl.NumberFormat('zh-CN')
function label(day: TokenDay) {
  return day === props.days.at(-1) ? '今天' : day.date.slice(5).replace('-', '/')
}
</script>

<template>
  <section class="surface-panel p-5 sm:p-6">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">近七天 Token 用量</h2>
      <button v-if="active" type="button" class="text-xs text-primary cursor-pointer" @click="selected = ''">查看七天合计</button>
      <span v-else class="text-xs text-base-content/60">回复模型 · 北京时间</span>
    </header>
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
      <div v-if="totals.total" class="plot">
        <button v-for="day in days" :key="day.date" type="button" :aria-pressed="active === day"
          :aria-label="`${day.date}，${day.total} Token`" @click="selected = active === day ? '' : day.date">
          <span class="column">
            <span class="bar" :style="{ height: `${day.total / peak * 100}%` }">
              <span v-for="item in series" :key="item.key" :style="{ flexGrow: day[item.key], background: item.color }"></span>
            </span>
            <span class="amount">{{ compact.format(day.total) }}</span>
          </span>
          <time :datetime="day.date">{{ label(day) }}</time>
        </button>
      </div>
      <div v-else class="empty">近七天暂无回复模型用量</div>
    </div>
  </section>
</template>

<style scoped>
section { container-type: inline-size; font-variant-numeric: tabular-nums; }
.usage-layout { display: grid; grid-template-columns: minmax(13rem, 1fr) minmax(0, 2.3fr); align-items: center; gap: 2rem; margin-top: 1.25rem; }
dl { display: grid; gap: .65rem; margin-top: 1.25rem; font-size: .83rem; }
dl div, dt { display: flex; align-items: center; gap: .55rem; }
dt { color: #536680; }
i { width: .6rem; height: .6rem; border-radius: 3px; }
dd { margin-left: auto; font-weight: 600; }
.plot { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.plot button { cursor: pointer; color: #536680; font-size: .74rem; border-radius: .55rem; padding: 1.75rem 0 .4rem; }
.plot button:is(:hover, [aria-pressed=true]) { background: #eff5ff; color: var(--color-primary); font-weight: 600; }
.column { display: flex; flex-direction: column-reverse; align-items: center; height: 8.5rem; border-bottom: 1px solid #dde5f2; background: repeating-linear-gradient(to bottom, #edf1f7 0px 1px, transparent 1px 25%); }
.bar { display: flex; flex-direction: column-reverse; width: min(50%, 2.7rem); flex: none; overflow: hidden; border-radius: .35rem .35rem 0 0; }
.amount { margin-bottom: .3rem; white-space: nowrap; }
time { display: block; margin-top: .65rem; }
.empty { display: grid; min-height: 10rem; place-items: center; background: #f7f9fc; border-radius: .6rem; font-size: .875rem; color: #62728b; }
@container (width < 43rem) {
  .usage-layout { grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
  dl { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem 1rem; }
  dl div { display: block; }
  dd { padding-left: 1.15rem; overflow-wrap: anywhere; }
  .plot button { font-size: clamp(.56rem, 3cqw, .75rem); }
}
</style>
