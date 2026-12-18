<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { QrcodeSvg } from 'qrcode.vue'
import type { ManagementOverview } from '../../../shared/ManagementStatus.js'
import StatusOverview from '../components/StatusOverview.vue'
import NavIcon from '../components/NavIcon.vue'
import { errorText, request } from '../api/request.js'

const props = defineProps<{ status?: ManagementOverview; avatar?: string; loading: boolean; error: string }>()
const emit = defineEmits<{ refresh: []; changed: []; failure: [message: string] }>()
const gatewayLabels = { connecting: '连接中', connected: '已连接', reconnecting: '重连中', unavailable: '无法连接', stopped: '未启用' }
const webhookLabels = { waiting: '等待平台回调', verified: '回调已验证', receiving: '已收到回调', disabled: '未启用' }
const checked = computed(() => {
  const time = Date.parse(props.status?.checkedAt ?? '')
  return Number.isFinite(time) ? new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—'
})
const connection = computed(() => {
  const status = props.status
  if (!status?.appId) return props.loading && !status ? '查询中' : '未登录'
  if (!status.account) return '查询失败'
  if (status.gateway !== 'stopped') return gatewayLabels[status.gateway]
  return status.webhook === 'disabled' ? '已登录' : webhookLabels[status.webhook]
})
const dialog = ref<HTMLDialogElement>()
const appId = ref('')
const secret = ref('')
const busy = ref(false)
const formError = ref('')
interface QrState { id: string; url?: string; appId?: string; error?: string }
const scanning = ref(false)
const qr = ref<QrState>()
let poll: ReturnType<typeof setTimeout>
let revision = 0

function cancelScan() {
  revision++
  clearTimeout(poll)
  if (qr.value) void request('/api/bots/qr', { action: 'cancel', id: qr.value.id }).catch(() => {})
  qr.value = undefined
  scanning.value = false
  formError.value = ''
}
onUnmounted(cancelScan)

async function scan() {
  cancelScan()
  scanning.value = true
  const current = revision
  async function refresh() {
    const id = qr.value?.id
    try {
      const result = await request<QrState>('/api/bots/qr', { action: id ? 'status' : 'start', id })
      if (current !== revision || !dialog.value?.open) {
        if (!id) void request('/api/bots/qr', { action: 'cancel', id: result.id }).catch(() => {})
        return
      }
      qr.value = result
      if (result.error) formError.value = result.error
      else if (result.appId) await save(result.id)
      else poll = setTimeout(refresh, 1500)
    } catch (error) { if (current === revision) formError.value = errorText(error) }
  }
  await refresh()
}

function add() {
  appId.value = ''
  secret.value = ''
  formError.value = ''
  dialog.value?.showModal()
}
async function save(scanId?: string) {
  if (busy.value) return
  busy.value = true
  formError.value = ''
  try {
    if (scanId) {
      await request('/api/bots/qr', { action: 'save', id: scanId })
      qr.value = undefined
    } else await request('/api/bots', { appId: appId.value.trim(), clientSecret: secret.value.trim() })
    dialog.value?.close()
    emit('changed')
  } catch (error) {
    qr.value = undefined
    formError.value = errorText(error)
  }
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
  <Teleport defer to="#page-actions">
    <button class="btn btn-ghost btn-sm" title="刷新状态" aria-label="刷新状态" :disabled="loading || busy" @click="emit('refresh')">
      <NavIcon name="refresh" /><span class="hidden sm:inline">刷新状态</span>
    </button>
    <button v-if="status?.appId" class="btn btn-ghost btn-sm text-error" title="退出机器人" aria-label="退出机器人" :disabled="busy" @click="logout">
      <NavIcon name="logout" /><span class="hidden sm:inline">退出机器人</span>
    </button>
    <button v-else-if="status" class="btn btn-primary btn-sm" :disabled="busy || loading" @click="add">添加机器人</button>
    <span class="h-5 border-l border-base-300" aria-hidden="true"></span>
  </Teleport>
  <div class="grid gap-5">
    <section class="surface-panel account-panel">
      <img :src="avatar || '/logo.svg'" alt="" class="size-16 shrink-0 object-cover" :class="{ 'rounded-full': avatar }">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="wrap-anywhere text-xl font-semibold">{{ status?.account?.username || (status?.appId ? '暂无账号资料' : 'QQ 机器人') }}</h2>
          <span class="connection" :class="{ online: status?.account && !['unavailable', 'reconnecting', 'connecting'].includes(status.gateway) }">{{ connection }}</span>
        </div>
        <div v-if="status?.appId" class="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-base-content/70">
          <span>AppID　{{ status.appId }}</span><span v-if="status.account?.id" class="break-all">用户 ID　{{ status.account.id }}</span>
        </div>
        <p v-else-if="status" class="mt-1 text-sm text-base-content/65">添加机器人后即可接收消息。</p>
      </div>
      <p v-if="status?.checkedAt" class="text-xs text-base-content/65">上次查询　{{ checked }}</p>
    </section>
    <StatusOverview v-if="status" :status="status" />
  </div>
  <dialog ref="dialog" class="modal" aria-labelledby="bot-dialog-title" @close="secret = ''; cancelScan()" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="!scanning && save()">
      <h2 id="bot-dialog-title" class="text-lg font-semibold">添加 QQ 机器人</h2>
      <div class="tabs tabs-box mt-4 grid grid-cols-2">
        <button type="button" class="tab" :class="{ 'tab-active': !scanning }" :disabled="busy" @click="cancelScan">AppID + AppSecret</button>
        <button type="button" class="tab" :class="{ 'tab-active': scanning }" :disabled="busy" @click="!scanning && scan()">QQ 扫码连接</button>
      </div>
      <div v-if="scanning" class="mt-5 grid justify-items-center gap-3 text-sm">
        <p v-if="busy" role="status">正在验证并保存…</p>
        <template v-else-if="!formError">
          <QrcodeSvg v-if="qr?.url" :value="qr.url" :size="192" :margin="4" aria-label="QQ 机器人授权二维码" />
          <span v-else class="loading loading-spinner loading-lg"></span>
          <p>{{ qr?.url ? '使用手机 QQ 扫码，选择机器人并确认授权。' : '正在获取二维码…' }}</p>
        </template>
        <button v-if="!busy" type="button" class="btn btn-ghost btn-sm" :disabled="!qr && !formError" @click="scan">刷新二维码</button>
      </div>
      <fieldset v-else class="fieldset mt-3 gap-2" :disabled="busy">
        <label for="bot-app-id" class="label">AppID</label><input id="bot-app-id" v-model="appId" class="input w-full" inputmode="numeric" pattern="[0-9]+" maxlength="32" autocomplete="off" required>
        <label for="bot-app-secret" class="label">AppSecret</label><input id="bot-app-secret" v-model="secret" class="input w-full" type="password" maxlength="512" autocomplete="new-password" required>
      </fieldset>
      <p v-if="formError" class="alert alert-error alert-soft mt-3" role="alert">{{ formError }}</p>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
        <button v-if="!scanning" class="btn btn-primary" :disabled="busy">{{ busy ? '正在验证…' : '验证并保存' }}</button>
      </div>
    </form>
  </dialog>
</template>


<style scoped>
.account-panel { display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap; padding: clamp(1.25rem, 3vw, 2.25rem); background: linear-gradient(115deg, #fff 35%, #e9f1ff); }
.connection { display: flex; align-items: center; gap: .4rem; border-radius: 2rem; padding: .25rem .65rem; font-size: .75rem; background: #eff3f9; color: #536680; }
.connection::before { content: ''; width: .4rem; height: .4rem; border-radius: 50%; background: currentColor; }
.online { background: #e0f6ed; color: #197154; }
@media (width < 45rem) { .account-panel > p { flex-basis: 100%; } }
</style>
