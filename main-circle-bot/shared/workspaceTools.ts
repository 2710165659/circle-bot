import { z } from 'zod'

export const workspaceListSchema = z.strictObject({ path: z.string().optional().describe('Workspace relative directory, defaults to the workspace root.') })
export const workspaceReadSchema = z.strictObject({ path: z.string().min(1).describe('Workspace relative file path.') })
export const workspaceWriteSchema = workspaceReadSchema.extend({ content: z.string().describe('Complete UTF-8 text, up to 1 MB.') })
export const workspaceTaskSchema = z.strictObject({
  taskId: z.string().trim().min(1).optional().describe('Task ID from a running receipt. Omit to list all active background tool calls in this conversation.'),
})
export const workspaceTools = [
  { name: 'workspace_task', description: 'Check background tool tasks in this conversation. With taskId, returns running, completed, error or not_found, including a saved image path or failure reason when available. Use for progress questions. Completion events arrive automatically. Do not poll.', schema: workspaceTaskSchema },
  { name: 'workspace_list', description: 'List files in the current conversation workspace. Paths are relative to the workspace.', schema: workspaceListSchema },
  { name: 'workspace_write', description: 'Create or replace a UTF-8 file in this conversation workspace, creating missing parent folders. Provide a relative path.', schema: workspaceWriteSchema },
  { name: 'workspace_read_image', description: 'Inspect a PNG, JPEG, WebP or GIF in this conversation workspace using a relative path. Requires image input.', schema: workspaceReadSchema },
  { name: 'workspace_read', description: 'Read a text file from the current conversation workspace. Paths are relative to the workspace.', schema: workspaceReadSchema },
] as const
