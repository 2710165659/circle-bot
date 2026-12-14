<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { errorText } from '../api/request.js'
import { deleteSkill, downloadSkill, listSkills, saveSkill } from '../api/settings.js'
import PageAdd from '../components/PageAdd.vue'
import SettingsPage from '../components/SettingsPage.vue'
import type { Skill } from '../types/settings.js'
import { base64File } from '../utils/base64File.js'

const skills = ref<Skill[]>()
const dialog = ref<HTMLDialogElement>()
const editing = ref<Skill>()
const deleting = ref(false)
const name = ref('')
const input = ref<HTMLInputElement>()
const busy = ref(false)
const error = ref('')
const localError = ref('')
const downloadError = ref<{ id: string; message: string }>()

async function download(skill: Skill) {
  busy.value = true
  downloadError.value = undefined
  try { await downloadSkill(skill) }
  catch (cause) { downloadError.value = { id: skill.id, message: errorText(cause) } }
  finally { busy.value = false }
}

onMounted(async () => {
  try { skills.value = (await listSkills()).skills }
  catch (cause) { error.value = errorText(cause) }
})

function open(skill?: Skill, remove = false) {
  editing.value = skill
  deleting.value = remove
  name.value = skill?.name ?? ''
  if (input.value) input.value.value = ''
  localError.value = ''
  dialog.value?.showModal()
}

function fileChanged() {
  const file = input.value?.files?.[0]
  if (file && !name.value.trim()) name.value = file.name.replace(/\.(md|skill|zip)$/i, '').slice(0, 100)
}

async function submit() {
  if (busy.value || !skills.value) return
  busy.value = true
  localError.value = ''
  try {
    const id = editing.value?.id
    if (deleting.value && id) {
      await deleteSkill(id)
      skills.value = skills.value.filter(skill => skill.id !== id)
    } else {
      const file = input.value?.files?.[0]
      if (file && (file.size === 0 || file.size > 10 * 1024 * 1024)) throw new Error('请选择大小在 1 字节至 10 MB 之间的文件。')
      const saved = await saveSkill({ id, name: name.value, filename: file?.name, content: file ? await base64File(file) : undefined })
      skills.value = [...skills.value.filter(skill => skill.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
    }
    dialog.value?.close()
  } catch (cause) { localError.value = errorText(cause) }
  finally { busy.value = false }
}
</script>

<template>
  <SettingsPage :error="error" :loading="!skills">
    <section v-if="skills" class="surface-panel divide-y divide-base-300">
      <p v-if="!skills.length" class="p-5 text-sm text-base-content/70">暂无 Skill</p>
      <article v-for="skill in skills" :key="skill.id" class="flex flex-wrap items-center justify-between gap-4 p-5">
        <div class="min-w-0 flex-1"><h2 class="wrap-anywhere font-semibold">{{ skill.name }}</h2><p class="mt-1 wrap-anywhere text-sm text-base-content/70">{{ skill.description || '未提供描述' }}</p></div>
        <div class="flex flex-wrap items-center gap-2">
          <span v-if="downloadError?.id === skill.id" class="text-sm text-error" role="alert">{{ downloadError.message }}</span>
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="download(skill)">下载</button>
          <button class="btn btn-sm" :disabled="busy" @click="open(skill)">编辑</button>
          <button class="btn btn-sm btn-ghost text-error" :disabled="busy" @click="open(skill, true)">删除</button>
        </div>
      </article>
    </section>
    <PageAdd label="添加 Skill" :disabled="!skills || busy" @click="open()" />
  </SettingsPage>
  <dialog ref="dialog" class="modal" aria-labelledby="skill-dialog-title" @cancel="busy && $event.preventDefault()">
    <form class="modal-box" @submit.prevent="submit">
      <h2 id="skill-dialog-title" class="text-lg font-semibold">{{ deleting ? '删除 Skill' : editing ? '编辑 Skill' : '添加 Skill' }}</h2>
      <p v-if="deleting" class="mt-4">确定删除「{{ editing?.name }}」及其上传文件？</p>
      <fieldset v-else class="grid gap-4 pt-4" :disabled="busy">
        <label class="field-label">名称<input v-model.trim="name" class="input w-full" required maxlength="100"></label>
        <label class="field-label">{{ editing ? '替换文件（可选）' : '上传文件或压缩包' }}<input ref="input" type="file" class="file-input w-full" :required="!editing" @change="fileChanged"><span class="text-sm font-normal text-base-content/70">最大 10 MB。压缩包先查根目录，再查唯一顶层文件夹中的 SKILL.md。</span></label>
      </fieldset>
      <p v-if="localError" class="mt-3 text-error" role="alert">{{ localError }}</p>
      <div class="modal-action"><button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button><button class="btn" :class="deleting ? 'btn-error' : 'btn-primary'" :disabled="busy">{{ deleting ? '删除' : '保存' }}</button></div>
    </form>
  </dialog>
</template>
