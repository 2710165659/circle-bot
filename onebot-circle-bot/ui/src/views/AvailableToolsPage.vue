<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { errorText } from '../api/request.js'
import { builtInTools, listSkills, mcpSettings } from '../api/settings.js'
import GroupOptions from '../components/GroupOptions.vue'
import SettingsPage from '../components/SettingsPage.vue'
import { useReplySettings } from '../composables/useReplySettings.js'
import { useGroupAssignments } from '../composables/useGroupAssignments.js'
import type { McpEntry, Skill, Tool } from '../types/settings.js'

const { settings, error } = useReplySettings()
const { saving, update } = useGroupAssignments(settings, 'tool')
const entries = ref<McpEntry[]>()
const builtin = ref<Tool[]>([])
const skills = ref<Skill[]>([])
const loadError = ref('')
const mcp = computed(() => entries.value?.flatMap(entry => entry.transport === 'builtin'
  ? builtin.value.map(tool => ({ id: `mcp:${entry.id}/${tool.name}`, name: tool.name, description: tool.description }))
  : [{ id: `mcp:${entry.id}`, name: entry.name, description: `${entry.transport}${entry.enabled ? '' : ' · 已停用'}` }]) ?? [])
const sections = computed(() => [
  { name: 'MCP', tools: mcp.value },
  { name: 'Skill', tools: skills.value.map(item => ({ id: `skill:${item.id}`, name: item.name, description: item.filename })) },
])
onMounted(async () => {
  try {
    const [servers, catalog, files] = await Promise.all([mcpSettings(), builtInTools(), listSkills()])
    entries.value = servers.entries
    builtin.value = catalog.tools
    skills.value = files.skills
  } catch (cause) { loadError.value = errorText(cause) }
})

</script>

<template>
  <SettingsPage :error="loadError || (!settings ? error : '')" :loading="!settings || !entries">
    <template v-if="settings && entries">
      <section v-for="section in sections" :key="section.name" class="surface-panel divide-y divide-base-300">
        <div class="settings-row settings-table-heading"><h2>{{ section.name }}</h2><span>生效用户组</span></div>
        <p v-if="!section.tools.length" class="p-5 text-sm text-base-content/70">暂无 {{ section.name }}</p>
        <div v-for="tool in section.tools" :key="tool.id" class="settings-row">
          <div class="min-w-0 wrap-anywhere"><h3 class="font-semibold">{{ tool.name }}</h3><p v-if="tool.description" class="mt-1 text-sm text-base-content/70">{{ tool.description }}</p></div>
          <GroupOptions :groups="settings.groups" :selected="settings.tools[tool.id] ?? []" :label="tool.name" :pending="id => saving(tool.id, id)" @change="(id, checked) => update(tool.id, id, checked)" />
        </div>
      </section>
    </template>
  </SettingsPage>
</template>
