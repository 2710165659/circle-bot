<script setup lang="ts">
import SettingsPage from '../components/SettingsPage.vue'
import GroupOptions from '../components/GroupOptions.vue'
import { useReplySettings } from '../composables/useReplySettings.js'
import { useGroupAssignments } from '../composables/useGroupAssignments.js'

const { settings, error } = useReplySettings()
const { saving, update } = useGroupAssignments(settings, 'command')
const commands = [{ id: 'new', description: '开启新对话' }, { id: 'compile', description: '压缩当前对话' }] as const
</script>

<template>
  <SettingsPage :error="error" :loading="!settings">
    <section v-if="settings" class="surface-panel divide-y divide-base-300">
      <div class="settings-row settings-table-heading"><span>指令</span><span>生效用户组</span></div>
      <div v-for="command in commands" :key="command.id" class="settings-row">
        <div><code class="font-semibold">/{{ command.id }}</code><p class="mt-1 text-sm text-base-content/70">{{ command.description }}</p></div>
        <GroupOptions :groups="settings.groups" :selected="settings.commands[command.id]" :label="`/${command.id}`" :pending="id => saving(command.id, id)" @change="(id, checked) => update(command.id, id, checked)" />
      </div>
    </section>
  </SettingsPage>
</template>
