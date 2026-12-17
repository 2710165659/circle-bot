import { beijingTime } from '../../shared/beijingTime.js'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { ConversationRun } from './ConversationRun.js'

export function asynchronousTools(tools: AgentTool[], run: ConversationRun): AgentTool[] {
  return tools.map(tool => ['qq_send', 'qq_send_image', 'qq_send_file', 'workspace_task'].includes(tool.name) ? tool : ({
    ...tool,
    description: `${tool.description}\nIf a new conversation event arrives while this tool is executing, it may return a running acknowledgement with a taskId. Execution continues in the background and the final result is automatically provided as a system event. Do not repeat the call or poll solely to await completion.`,
    execute: async (...args: Parameters<typeof tool.execute>) => {
      const startedAt = Date.now()
      const task = Promise.resolve().then(() => tool.execute(...args))
      const result = await Promise.race([
        task.then(value => ({ done: true as const, value })),
        run.interrupt.then(() => ({ done: false as const }))
      ])
      if (result.done) return result.value
      const normalized = task.catch(error => ({ isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }] }))
      const taskId = run.background(normalized, tool.name, args[0], startedAt)
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ status: 'running', taskId, time: beijingTime(), completionNotification: true, message: 'Execution continues in the background. Completion will be reported automatically. Do not repeat this call or poll for completion.' }) }],
        details: undefined
      }
    }
  }))
}
