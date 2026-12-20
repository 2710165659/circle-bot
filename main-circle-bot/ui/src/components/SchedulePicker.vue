<script setup lang="ts">
import { computed } from 'vue'
import { beijingTime } from '../../../shared/beijingTime.js'
import type { Repeat } from '../../../shared/conversationData.js'

defineProps<{ label: string }>()
const time = defineModel<string>('time', { required: true })
const repeat = defineModel<Repeat>('repeat', { required: true })
const day = computed({
  get: () => time.value.slice(0, 10),
  set: value => { time.value = value + 'T' + time.value.split('T')[1] },
})
const clock = computed(() => time.value.split('T')[1].split(':'))
const units = ['时', '分', '秒']

function selectTime(index: number, event: Event) {
  const parts = [...clock.value]
  parts[index] = (event.target as HTMLSelectElement).value
  time.value = day.value + 'T' + parts.join(':')
}

function pickDate(event: MouseEvent) {
  const input = event.currentTarget as HTMLInputElement
  if (event.isTrusted && !input.disabled) input.showPicker?.()
}
</script>

<template>
  <div class="field-label min-w-0" role="group" :aria-label="label">
    <span>{{ label }}（北京时间 UTC+8）</span>
    <div class="grid min-w-0 gap-2 sm:grid-cols-[2fr_3fr]">
      <input v-model="day" type="date" aria-label="日期" class="input w-full min-w-0 cursor-pointer"
        :min="beijingTime().slice(0, 10)" required @click="pickDate">
      <div class="grid min-w-0 grid-cols-3 gap-1">
        <select v-for="(unit, index) in units" :key="unit" class="select w-full min-w-0 ps-2 pe-5"
          :aria-label="unit" :value="clock[index]" @change="selectTime(index, $event)">
          <option v-for="n in (index === 0 ? 24 : 60)" :key="n" :value="String(n - 1).padStart(2, '0')">
            {{ String(n - 1).padStart(2, '0') }} {{ unit }}
          </option>
        </select>
      </div>
    </div>
  </div>
  <label class="field-label">重复
    <select v-model="repeat" class="select w-full" aria-label="重复">
      <option v-for="(name, value) in repeatLabels" :key="value" :value="value">{{ name }}</option>
    </select>
    <span v-if="repeat === 'monthly' && Number(day.slice(-2)) > 28" class="text-xs font-normal text-base-content/70">遇到短月时，安排在当月最后一天。</span>
  </label>
</template>

<script lang="ts">
export const repeatLabels = { once: '仅一次', hourly: '每小时', daily: '每天', weekly: '每周', monthly: '每月' } satisfies Record<Repeat, string>
</script>
