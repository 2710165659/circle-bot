import { z } from 'zod'
import { beijingTime } from '../../../shared/beijingTime.js'
import { repeatSchema } from '../../storage/schedule.js'
import type { ConversationData } from '../../storage/ConversationData.js'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'

const id = z.uuid()
const at = z.iso.datetime({ offset: true }).describe('Future time.')
const prompt = z.string().trim().min(1).max(4000)
const empty = z.strictObject({})
const byId = z.strictObject({ id })
const createTask = z.strictObject({ at, prompt, repeat: repeatSchema })
const updateTask = createTask.partial().extend({ id }).refine(value => value.at || value.prompt || value.repeat, 'Provide at, prompt or repeat.')

export const taskTools = [
  { name: 'task_create', description: 'Create', schema: createTask },
  { name: 'task_list', description: 'List', schema: empty },
  { name: 'task_update', description: 'Update', schema: updateTask },
  { name: 'task_delete', description: 'Delete', schema: byId },
]

export function callTaskTool(data: ConversationData, scope: ConversationScope, name: string, args: unknown) {
  switch (name) {
    case 'task_create': {
      const { prompt, at, repeat } = createTask.parse(args)
      return data.saveTask(scope, prompt, at, undefined, { repeat })
    }
    case 'task_update': {
      const { id, prompt, at, repeat } = updateTask.parse(args)
      return data.saveTask(scope, prompt, at, id, { repeat })
    }
    case 'task_delete': return data.deleteTask(scope, byId.parse(args).id)
    case 'task_list':
      empty.parse(args)
      return { tasks: data.tasks(scope).map(({ dueAt, finishedAt, ...task }) => ({
        ...task, at: beijingTime(dueAt), finishedAt: finishedAt === null ? null : beijingTime(finishedAt),
      })) }
    default: throw new Error('Unknown task tool.')
  }
}
