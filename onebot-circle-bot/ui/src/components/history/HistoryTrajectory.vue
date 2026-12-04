<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import type { ConversationContact } from '../../../../shared/ConversationContact.js'
import type { HistoryMessage } from '../../../../shared/LiveMessage.js'
import type { TrajectoryContextEntry, TrajectoryEvent, TrajectoryKind } from '../../../../shared/Trajectory.js'
import HistoryMessageContent from './HistoryMessageContent.vue'
import TrajectoryEventContent from './TrajectoryEventContent.vue'
import { messageText, messageTime } from './historyMessageDisplay.js'

const props = defineProps<{ entries: TrajectoryContextEntry[]; contact: ConversationContact }>()
const opened = ref<string>()
const detailsId = useId()
const labels = { prompt: '系统提示词', request: '模型请求', 'tool-call': '工具调用', command: '会话命令', error: '执行异常' } satisfies Record<TrajectoryKind, string>

type Row = { key: string; timestamp: string } & (
  { kind: 'message'; message: HistoryMessage } | { kind: 'event'; event: TrajectoryEvent; caption: string } | { kind: 'summary'; text: string }
)
const rows = computed(() => {
  const result: Row[] = []
  let firstInput = 0
  for (const entry of props.entries) {
    if (entry.kind === 'summary') {
      result.push({ ...entry, key: `summary:${entry.timestamp}` })
      firstInput = result.length
      continue
    }
    const { message, events } = entry
    if (message.direction === 'sent') {
      firstInput = result.length
      continue
    }
    const [firstEvent, ...laterEvents] = events
    const startsWithPrompt = firstEvent?.kind === 'prompt'
    if (startsWithPrompt) result.splice(firstInput, 0, eventRow(firstEvent))
    result.push({ kind: 'message', key: `message:${message.id}`, timestamp: message.timestamp, message })
    for (const event of startsWithPrompt ? laterEvents : events) result.push(eventRow(event))
    if (events.length) firstInput = result.length
  }
  return result
})

function preview(message: HistoryMessage) {
  const { recalled, attachments, quote } = message
  if (recalled) return '消息已撤回'
  return messageText(message) || attachments.map(file => file.name).join('、') || quote?.text || (quote ? '引用消息' : '暂无可展示内容')
}

function eventRow(event: TrajectoryEvent): Row {
  const parts = [labels[event.kind]]
  if (event.durationMs !== undefined) {
    const duration = event.durationMs
    parts.push(event.kind === 'request'
      ? `${(duration / 1000).toFixed(duration >= 1000 ? 2 : 3)} s`
      : `${Math.round(duration)} ms`)
  }
  if (event.status) parts.push(event.status === 'error' ? '失败' : '已中断')
  return { kind: 'event', key: `event:${event.id}`, timestamp: event.timestamp, event, caption: parts.join(' · ') }
}

async function toggleDetails(id: string, event: MouseEvent) {
  const row = event.currentTarget as HTMLTableRowElement
  opened.value = opened.value === id ? undefined : id
  if (!opened.value) return
  await nextTick()
  if (opened.value === id) row.nextElementSibling?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <table class="history-trajectory">
    <colgroup><col class="trajectory-time"><col class="trajectory-event"><col></colgroup>
    <thead>
      <tr><th scope="col">时间</th><th scope="col">事件</th><th scope="col">内容</th></tr>
    </thead>
    <tbody>
      <template v-for="row in rows" :key="row.key">
        <tr class="trajectory-row" :data-kind="row.kind === 'event' ? row.event.kind : row.kind" :data-open="opened === row.key" @click="toggleDetails(row.key, $event)">
          <td>
            <time :datetime="row.timestamp" :title="messageTime(row.timestamp)">
              <span v-for="(part, index) in messageTime(row.timestamp).split(' ')" :key="index" :class="{ 'trajectory-date': index === 0 }">{{ part }}{{ index === 0 ? ' ' : '' }}</span>
            </time>
          </td>
          <td v-if="row.kind === 'message'">
            <span class="trajectory-event-label" :title="`收到 · ${row.message.nickname}`">收到 · {{ row.message.nickname }}</span>
          </td>
          <td v-else-if="row.kind === 'event'">
            <span class="trajectory-event-label" :title="row.caption">{{ row.caption }}</span>
          </td>
          <td v-else><span class="trajectory-event-label">上下文摘要</span></td>
          <td>
            <button type="button" class="trajectory-expand" :aria-expanded="opened === row.key" :aria-controls="opened === row.key ? detailsId : undefined" :aria-label="opened === row.key ? '收起详情' : undefined">
              <span v-if="opened !== row.key" class="truncate">{{ row.kind === 'message' ? preview(row.message) : row.kind === 'event' ? row.event.preview : row.text }}</span>
              <svg viewBox="0 0 16 16" class="size-4 shrink-0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
            </button>
          </td>
        </tr>
        <tr v-if="opened === row.key" :id="detailsId" class="trajectory-detail">
          <td colspan="3">
            <HistoryMessageContent v-if="row.kind === 'message'" :message="row.message" />
            <TrajectoryEventContent v-else-if="row.kind === 'event'" :event="row.event" :contact="contact" :label="labels[row.event.kind]" />
            <p v-else class="whitespace-pre-wrap wrap-anywhere">{{ row.text }}</p>
          </td>
        </tr>
      </template>
    </tbody>
  </table>
</template>

<style scoped>
.history-trajectory { --trajectory-header-height: 3.35rem; width: 100%; table-layout: fixed; border-spacing: 0; font-size: .875rem; }
.trajectory-time { width: 8.5rem; }
.trajectory-event { width: 11.75rem; }
.history-trajectory th { position: sticky; top: 0; z-index: 1; height: var(--trajectory-header-height); border-bottom: 1px solid var(--color-base-300); padding: 0 .9rem; background: var(--color-base-200); color: #53667e; font-size: .75rem; font-weight: 600; text-align: left; }
.history-trajectory td { height: 2.8rem; border-bottom: 1px solid var(--color-base-300); padding: .3rem .9rem; }
.trajectory-row { cursor: pointer; }
.trajectory-row:hover, .trajectory-row:focus-within, .trajectory-row[data-open=true] { background: #eef4fc; }
.trajectory-row time { color: #53667e; font-size: .75rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.trajectory-event-label { display: block; overflow: hidden; color: var(--event-color, #405774); font-size: .8rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; text-overflow: ellipsis; }
.trajectory-row[data-kind=message] { --event-color: #334e74; }
.trajectory-row[data-kind=prompt] { --event-color: #703d91; }
.trajectory-row[data-kind=request] { --event-color: var(--color-primary); }
.trajectory-row[data-kind=tool-call] { --event-color: var(--color-info); }
.trajectory-row[data-kind=command] { --event-color: #8b426a; }
.trajectory-row[data-kind=error] { --event-color: var(--color-error); }
.trajectory-expand { display: flex; min-height: 2rem; width: 100%; align-items: center; justify-content: space-between; gap: .4rem; border-radius: .25rem; text-align: left; cursor: pointer; }
.trajectory-expand svg { margin-left: auto; color: #53667e; }
.trajectory-expand[aria-expanded=true] svg { transform: rotate(90deg); }
.trajectory-detail { scroll-margin-top: var(--trajectory-header-height); background: #f7faff; }
.history-trajectory .trajectory-detail td { padding: .85rem .9rem; overflow-wrap: anywhere; }
.trajectory-detail :deep(.history-message-text + .chat-files) { margin-top: .4rem; }
@container (width < 40rem) {
  .history-trajectory { --trajectory-header-height: 2.9rem; }
  .trajectory-time { width: 4.65rem; }
  .trajectory-event { width: 11rem; }
  .history-trajectory th, .history-trajectory td { padding-inline: .55rem; }
  .trajectory-date { display: none; }
}
</style>
