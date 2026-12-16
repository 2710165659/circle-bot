import type { BotEntry } from '../custom-agent/BotConfig.js'
import type { DshWorkspace } from '../mcps/dsh/DshIntegration.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'

export async function workspacePrompt(ready: Promise<DshWorkspace | undefined>, library: SkillLibrary, selected: BotEntry) {
  if (!selected.skills.length && !selected.tools.some(key => key.startsWith('mcp:dsh/') || key.startsWith('mcp:workspace/') || key.startsWith('mcp:image/'))) {
    void ready.then(workspace => workspace && library.mountWorkspace([], workspace.path)).catch(error => console.error('清理工作区 Skill 失败', error))
    return selected.prompt
  }
  const workspace = await ready
  if (!workspace) {
    if (selected.skills.length) throw new Error('启用 Skill 需要可用的 DSH 工作区。')
    return selected.prompt
  }
  const catalog = await library.mountWorkspace(selected.skills, workspace.path)
  if (!catalog.length) return selected.prompt
  return `${selected.prompt}\n\nAvailable workspace skills: ${JSON.stringify(catalog)}\nDelegate skill tasks to DSH with dsh_send. Include the skill name and its exact SKILL.md path in the prompt. Omit sessionId for independent tasks. Pass a previous sessionId only for an explicit follow-up. Supporting resources are relative to SKILL.md.`
}
