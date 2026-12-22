import type { BotEntry } from '../custom-agent/BotConfig.js'
import type { DshWorkspace } from '../mcps/dsh/DshIntegration.js'
import type { SkillLibrary } from '../storage/SkillLibrary.js'

export async function workspacePrompt(ready: Promise<DshWorkspace | undefined>, library: SkillLibrary, selected: BotEntry) {
  if (!selected.skills.length && !selected.tools.some(key => key.startsWith('mcp:dsh/') || key.startsWith('mcp:workspace/') || key.startsWith('mcp:image/'))) {
    void ready.then(workspace => workspace && library.mountWorkspace([], workspace.path)).catch(error => console.error('清理工作区 Skill 失败', error))
    return ''
  }
  const workspace = await ready
  if (!workspace) {
    if (selected.skills.length) throw new Error('启用 Skill 需要可用的 DSH 工作区。')
    return ''
  }
  const catalog = await library.mountWorkspace(selected.skills, workspace.path)
  if (!catalog.length) return ''
  return `Delegate skills via dsh_send with name and exact SKILL.md path. Resources are relative to SKILL.md.\n${JSON.stringify(catalog)}`
}
