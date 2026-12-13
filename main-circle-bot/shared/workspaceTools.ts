import { z } from 'zod'

export const workspaceListSchema = z.strictObject({ path: z.string().optional().describe('Workspace relative directory, defaults to the workspace root.') })
export const workspaceReadSchema = z.strictObject({ path: z.string().min(1).describe('Workspace relative file path.') })
export const workspaceTools = [
  { name: 'workspace_list', description: 'List files in the current conversation workspace. Paths are relative to the workspace.', schema: workspaceListSchema },
  { name: 'workspace_read', description: 'Read a text file from the current conversation workspace. Paths are relative to the workspace.', schema: workspaceReadSchema },
] as const
