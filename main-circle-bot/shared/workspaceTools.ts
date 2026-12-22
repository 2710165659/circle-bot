import { z } from 'zod'

export const workspaceListSchema = z.strictObject({ path: z.string().optional() })
export const workspaceReadSchema = z.strictObject({ path: z.string().min(1) })
export const workspaceWriteSchema = workspaceReadSchema.extend({ content: z.string().describe('UTF-8, up to 1 MB.') })
export const workspaceTaskSchema = z.strictObject({
  taskId: z.string().trim().min(1).optional().describe('Omit to list active tasks.'),
})
export const workspaceTools = [
  { name: 'workspace_task', description: 'Check background tool progress by taskId, including saved paths and errors.', schema: workspaceTaskSchema },
  { name: 'workspace_list', description: 'List directory', schema: workspaceListSchema },
  { name: 'workspace_write', description: 'Write file', schema: workspaceWriteSchema },
  { name: 'workspace_read_image', description: 'Read image', schema: workspaceReadSchema },
  { name: 'workspace_read', description: 'Read text', schema: workspaceReadSchema },
] as const
