<script setup lang="ts">
import { computed } from 'vue'
import type { ManagementOverview } from '../../../shared/ManagementStatus.js'
import NavIcon from './NavIcon.vue'
import TokenOverview from './TokenOverview.vue'

const props = defineProps<{ status: ManagementOverview }>()
const metrics = [
  { key: 'received', label: '今日接收', icon: 'messages' },
  { key: 'sent', label: '今日发送', icon: 'send' },
  { key: 'groups', label: '活跃群聊', icon: 'groups' },
  { key: 'people', label: '活跃私聊', icon: 'person' },
] as const
const resources = computed(() => {
  const { enabled, total, models, services, skills } = props.status.resources
  return [
    { label: '已启用配置', icon: 'replies', value: `${enabled} / ${total}`, page: 'bots' },
    { label: '回复模型', icon: 'ai', value: models, page: 'ai' },
    { label: 'MCP 服务', icon: 'tools', value: services, page: 'mcp' },
    { label: 'Skill 库', icon: 'skill', value: skills, page: 'skill' },
  ] as const
})
const today = computed(() => props.status.activity.at(-1)!)
const peak = computed(() => Math.max(...props.status.activity.flatMap(day => [day.received, day.sent])))
const step = computed(() => {
  const rough = Math.max(1, peak.value / 4)
  const unit = 10 ** Math.floor(Math.log10(rough))
  return Math.ceil(rough / unit) * unit
})
</script>

<template>
  <dl class="metrics surface-panel">
    <div v-for="metric in metrics" :key="metric.key">
      <dt><NavIcon :name="metric.icon" />{{ metric.label }}</dt>
      <dd>{{ today[metric.key].toLocaleString('zh-CN') }}</dd>
    </div>
  </dl>
  <TokenOverview :key="status.appId ?? ''" :app-id="status.appId" :days="status.tokens" />
  <div class="overview-grid">
    <section class="surface-panel p-5 sm:p-6">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-semibold">近七天消息量</h2>
        <div class="legend"><span>接收</span><span>发送</span></div>
      </header>
      <div v-if="peak" class="chart">
        <div v-for="tick in [4, 3, 2, 1, 0]" :key="tick" class="guide" aria-hidden="true">{{ tick * step }}</div>
        <div class="bars">
          <div v-for="day in status.activity" :key="day.date" class="day" tabindex="0" :aria-label="`${day.date}，接收 ${day.received}，发送 ${day.sent}`">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <rect v-for="(value, i) in [day.received, day.sent]" :key="i" :x="i * 55" :y="100 - value * 25 / step" width="45" :height="value * 25 / step" rx="4" ry="1.5" />
            </svg>
            <time :datetime="day.date">
              <template v-if="day === today">今天</template>
              <template v-else><span class="hidden sm:inline">{{ day.date.slice(5, 7) }}/</span>{{ day.date.slice(8) }}<span class="sm:hidden">日</span></template>
            </time>
            <span class="point">接收 {{ day.received }}<br>发送 {{ day.sent }}</span>
          </div>
        </div>
      </div>
      <p v-else class="grid min-h-48 place-items-center text-sm text-base-content/60">近七天暂无消息</p>
    </section>
    <section class="surface-panel p-5 sm:p-6">
      <h2 class="mb-3 font-semibold">配置概览</h2>
      <a v-for="item in resources" :key="item.page" :href="`#${item.page}`" class="resource">
        <NavIcon :name="item.icon" />{{ item.label }}<strong>{{ item.value }}</strong><NavIcon name="arrow" />
      </a>
    </section>
  </div>
</template>

<style scoped>
.metrics { display: grid; grid-template-columns: repeat(4, 1fr); padding: 1.5rem 0; row-gap: 1.5rem; }
.metrics div { padding-inline: clamp(1rem, 3vw, 2.5rem); border-left: 1px solid var(--color-base-300); }
.metrics div:first-child { border: 0; }
dt, .legend, .resource { display: flex; align-items: center; gap: .65rem; color: #536680; font-size: .86rem; }
dt svg { color: var(--color-primary); }
dd { font-size: 1.85rem; font-weight: 650; font-variant-numeric: tabular-nums; margin-top: .5rem; line-height: 1.15; }
.overview-grid { display: grid; grid-template-columns: minmax(0, 1.9fr) minmax(16rem, 1fr); gap: 1.25rem; }
.resource { min-height: 3.4rem; gap: .8rem; }
.resource + .resource { border-top: 1px solid #edf1f6; }
.resource strong { margin-left: auto; color: var(--color-base-content); font-size: 1rem; }
.resource svg:last-child { width: 1rem; color: #8291a8; }
.resource:hover { color: var(--color-primary); }
.legend { font-size: .75rem; gap: 1.25rem; }
.legend span::before { content: ''; display: inline-block; width: .6rem; height: .6rem; margin-right: .4rem; border-radius: 3px; }
.legend span:first-child::before, rect:first-child { background: #426ee0; fill: #426ee0; }
.legend span:last-child::before, rect:last-child { background: #70c7bc; fill: #70c7bc; }
.chart { position: relative; display: grid; gap: 2.65rem; margin: 2rem 0 2rem; color: #677a95; font-size: .72rem; font-variant-numeric: tabular-nums; }
.guide { display: flex; align-items: center; height: 0; width: 100%; gap: .6rem; text-align: right; }
.guide::after { content: ''; flex: 1; border-bottom: 1px dashed #e1e8f2; }
.bars { position: absolute; inset: 0 0 0 2rem; display: grid; grid-template-columns: repeat(7, 1fr); }
.day { position: relative; display: grid; justify-items: center; }
.day svg { position: absolute; height: 100%; width: min(55%, 2.4rem); }
time { position: absolute; top: calc(100% + .75rem); }
.day:last-child time { color: var(--color-primary); font-weight: 600; }
.point { display: none; position: absolute; top: 0; background: #172b49; color: white; border-radius: .5rem; padding: .55rem .8rem; white-space: nowrap; z-index: 1; }
.day:is(:hover, :focus-visible) .point { display: block; }
.day:last-child .point { right: 0; }
@media (width < 50rem) { .overview-grid { grid-template-columns: minmax(0, 1fr); } }
@media (width < 40rem) { .metrics { grid-template-columns: repeat(2, 1fr); } .metrics div:nth-child(3) { border: 0; } .chart { font-size: .65rem; } }
</style>
