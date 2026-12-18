import { beijingTime } from '../../shared/beijingTime.js'
import { randomUUID } from 'node:crypto'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'

export type BackgroundResult = Pick<AgentToolResult, 'content' | 'isError'>

export interface BackgroundTask {
  taskId: string
  toolName: string
  startedAt: string
  status: 'running' | 'completed' | 'error'
  finishedAt?: string
  path?: string
  error?: string
}

function resultData(result: BackgroundResult) {
  const [block] = result.content
  if (result.content.length !== 1 || block.type !== 'text') return result.content
  try { return JSON.parse(block.text) }
  catch { return block.text }
}

export class BackgroundTasks {
  private readonly running = new Map<string, BackgroundTask>()
  private readonly finished = new Map<string, BackgroundTask>()

  start(toolName: string, callId: string, startedAt: number) {
    const taskId = this.running.has(callId) || this.finished.has(callId) ? randomUUID() : callId
    this.running.set(taskId, { taskId, toolName, startedAt: beijingTime(startedAt), status: 'running' })
    return taskId
  }

  finish(taskId: string, result: BackgroundResult) {
    const running = this.running.get(taskId)!
    this.running.delete(taskId)
    const task: BackgroundTask = { ...running, status: result.isError ? 'error' : 'completed', finishedAt: beijingTime() }
    const data = resultData(result)
    if (result.isError) {
      const reason = data?.result ?? data?.message ?? data
      if (typeof reason === 'string') task.error = reason.slice(0, 512)
    } else if (task.toolName === 'image_generate' && typeof data?.path === 'string') {
      task.path = data.path
    }
    this.finished.set(taskId, task)
    if (this.finished.size > 20) this.finished.delete(this.finished.keys().next().value!)
    return JSON.stringify({
      event: 'tool_task_completed', ...task, time: task.finishedAt, completed: true,
      result: data,
    })
  }

  query(taskId?: string) {
    if (!taskId) return { tasks: [...this.running.values()] }
    return this.running.get(taskId) ?? this.finished.get(taskId) ?? { taskId, status: 'not_found' }
  }
}
