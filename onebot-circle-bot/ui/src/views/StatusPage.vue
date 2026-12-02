<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ManagementStatus } from '../../../shared/ManagementStatus.js'
import { errorText, request } from '../api/request.js'

const props = defineProps<{ status?: ManagementStatus; avatar?: string; loading: boolean; error: string }>()
const emit = defineEmits<{ refresh: []; changed: []; failure: [message: string] }>()
const gatewayLabels = { connecting: '连接中', connected: '已连接', reconnecting: '重连中', unavailable: '无法连接', stopped: '未启用' }
const webhookLabels = { waiting: '等待平台回调', verified: '回调已验证', receiving: '已收到回调', disabled: '未启用' }
const checked = computed(() => {
  const time = Date.parse(props.status?.checkedAt ?? '')
  return Number.isFinite(time) ? new Date(time).toLocaleString('zh-CN', { hour12: false }) : '—'
})
const dialog = ref<HTMLDialogElement>()
const appId = ref('')
const secret = ref('')
const busy = ref(false)
const formError = ref('')
function add() {
  appId.value = ''
  secret.value = ''
  formError.value = ''
  dialog.value?.showModal()
}
async function save() {
  if (busy.value) return
  busy.value = true
  formError.value = ''
  try {
    await request('/api/bots', { appId: appId.value.trim(), clientSecret: secret.value.trim() })
    dialog.value?.close()
    emit('changed')
  } catch (error) { formError.value = errorText(error) }
  finally { busy.value = false }
}
async function logout() {
  if (busy.value) return
  busy.value = true
  try { await request('/api/bots/logout', {}); emit('changed') }
  catch (error) { emit('failure', errorText(error)) }
  finally { busy.value = false }
}
</script>

<template>
  <p v-if="error || status?.error" class="alert alert-error alert-soft mb-4" role="alert">{{ error || status?.error }}</p>
  <div class="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
    <section class="card border border-base-300 bg-base-100">
      <div class="card-body gap-4 p-5 sm:p-6">
        <div class="flex items-center justify-between gap-3">
          <h2 class="card-title">机器人账号</h2>
          <span v-if="!status?.account" class="text-sm text-base-content/70" role="status">{{ !status && loading ? '正在查询' : status?.appId ? '查询失败' : '未登录' }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-4">
          <div class="avatar" :class="{ 'avatar-placeholder': !avatar }"><div class="w-15 rounded-full bg-base-300 text-xl"><img v-if="avatar" :src="avatar" alt="机器人头像"><span v-else>QQ</span></div></div>
          <div class="min-w-0 flex-1">
            <strong class="block break-words text-lg">{{ status?.account?.username || (status?.appId ? '暂无账号资料' : '请添加 QQ 机器人') }}</strong>
            <p class="text-sm text-base-content/65">{{ status?.account?.bot ? 'QQ 机器人' : 'QQ 开放平台' }}</p>
          </div>
          <button v-if="status && !status.appId" class="btn btn-primary btn-sm" :disabled="busy || loading" @click="add">添加机器人</button>
          <button v-else-if="status?.appId" class="btn btn-sm" :disabled="busy" @click="logout">退出机器人</button>
        </div>
        <dl v-if="status?.appId || status?.account?.id" class="divide-y divide-base-300 border-y border-base-300 text-sm">
          <div v-if="status?.appId" class="flex justify-between gap-3 py-2"><dt>AppID</dt><dd class="min-w-0 break-all text-right font-mono">{{ status.appId }}</dd></div>
          <div v-if="status?.account?.id" class="flex justify-between gap-3 py-2"><dt class="shrink-0">用户 ID</dt><dd class="min-w-0 break-all text-right font-mono">{{ status.account.id }}</dd></div>
        </dl>
      </div>
    </section>
    <section class="card border border-base-300 bg-base-100">
      <div class="card-body p-5 sm:p-6">
        <div class="mb-2 flex items-center justify-between gap-3"><h2 class="card-title">消息接入</h2><button class="btn btn-sm" :disabled="loading" @click="emit('refresh')">刷新状态</button></div>
        <dl class="divide-y divide-base-300 text-sm">
          <div class="flex items-center justify-between py-2"><dt>WebSocket</dt><dd>{{ status ? gatewayLabels[status.gateway] : '—' }}</dd></div>
          <div class="flex items-center justify-between py-2"><dt>Webhook</dt><dd>{{ status ? webhookLabels[status.webhook] : '—' }}</dd></div>
          <div class="flex items-center justify-between py-2"><dt>账号查询时间</dt><dd>{{ checked }}</dd></div>
        </dl>
      </div>
    </section>
  </div>
  <dialog ref="dialog" class="modal" aria-labelledby="bot-dialog-title" @close="secret = ''" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="save">
      <h2 id="bot-dialog-title" class="text-lg font-semibold">添加 QQ 机器人</h2>
      <fieldset class="fieldset mt-3 gap-2" :disabled="busy">
        <label for="bot-app-id" class="label">AppID</label><input id="bot-app-id" v-model="appId" class="input w-full" inputmode="numeric" pattern="[0-9]+" maxlength="32" autocomplete="off" required>
        <label for="bot-app-secret" class="label">AppSecret</label><input id="bot-app-secret" v-model="secret" class="input w-full" type="password" maxlength="512" autocomplete="new-password" required>
      </fieldset>
      <p v-if="formError" class="alert alert-error alert-soft mt-3" role="alert">{{ formError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn btn-primary" :disabled="busy">{{ busy ? '正在验证…' : '验证并保存' }}</button></div>
    </form>
  </dialog>
</template>

