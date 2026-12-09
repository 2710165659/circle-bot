<script setup lang="ts">
import type { MessageTrigger } from '../../../../shared/MessageTrigger.js'
import { messageTriggerOptions } from '../../../../shared/MessageTrigger.js'

const trigger = defineModel<MessageTrigger>({ required: true })
</script>

<template>
  <div class="grid gap-3">
    <label class="field-label">触发时机<select v-model="trigger.mode" class="select w-full"><option v-for="option in messageTriggerOptions" :key="option.value" :value="option.value">{{ option.label }}</option></select></label>
    <p v-if="trigger.mode === 'mention'" class="text-sm text-base-content/65">消息中 @ 机器人时触发，开头、结尾或正文中均可。私聊也需要明确 @ 机器人。</p>
    <label v-else-if="trigger.mode === 'keyword'" class="field-label">关键词<input v-model="trigger.keywords" class="input w-full" placeholder="你好;帮助;机器人" maxlength="4000" required><span class="text-sm font-normal text-base-content/65">多个关键词用 ; 分隔，正文包含任意一个即触发，区分大小写。</span></label>
    <label v-else-if="trigger.mode === 'regex'" class="field-label">正则表达式<input v-model="trigger.pattern" class="input w-full font-mono" placeholder="^(你好|帮助)" maxlength="4000" required><span class="text-sm font-normal text-base-content/65">匹配消息正文，填写表达式本身，无需两侧的 /。</span></label>
  </div>
</template>
