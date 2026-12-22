import { mimeType } from '../../qqbot-sdk/downloadImage.js'
import { workspaceListSchema, workspaceReadSchema, workspaceTaskSchema, workspaceWriteSchema } from '../../../shared/workspaceTools.js'
import type { BackgroundTasks } from '../../custom-agent/BackgroundTasks.js'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'
import type { MCPConfig } from '../qqbot-mcp-bridge/MCPConfig.js'
import { dshConnection } from '../dsh/connection.js'

export class WorkspaceIntegration {
  constructor(private readonly config: Pick<MCPConfig, 'entries'>, private readonly tasks?: BackgroundTasks) {}

  private async request(scope: ConversationScope, action: 'list' | 'read' | 'write', path: string, signal?: AbortSignal, write?: string, encoding?: 'base64') {
    const connection = dshConnection(this.config.entries)
    if (!connection) throw new Error('DSH workspace service is not configured.')
    const timeout = AbortSignal.timeout(30000)
    const response = await fetch(new URL('/circle-api/workspace/' + action, connection.base), {
      method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: scope, path, write, encoding }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    const result = await response.json() as { error?: string; data?: string; content?: string; path?: string }
    if (!response.ok) throw new Error(result.error ?? 'Workspace request failed.')
    return result
  }

  async writeImage(scope: ConversationScope, path: string, data: Buffer, signal: AbortSignal) {
    const result = await this.request(scope, 'write', path, signal, data.toString('base64'), 'base64')
    if (!result.path) throw new Error('Workspace did not return the image path.')
    return { path: result.path, bytes: data.length }
  }

  async readImage(scope: ConversationScope, path: string, signal: AbortSignal) {
    const { data } = await this.request(scope, 'read', path, signal)
    const type = data && mimeType(Buffer.from(data, 'base64'))
    if (!data || !type) throw new Error('Expected a PNG, JPEG, WebP or GIF image.')
    return { type: 'image' as const, mimeType: type, data }
  }

  async call(scope: ConversationScope, name: string, args: unknown, signal: AbortSignal) {
    if (name === 'workspace_task') {
      if (!this.tasks) throw new Error('当前会话的后台任务查询不可用。')
      return this.tasks.query(workspaceTaskSchema.parse(args).taskId)
    }
    if (name === 'workspace_list') return this.request(scope, 'list', workspaceListSchema.parse(args).path ?? '', signal)
    if (name === 'workspace_write') {
      const { path, content } = workspaceWriteSchema.parse(args)
      return this.request(scope, 'write', path, signal, content)
    }
    const { path } = workspaceReadSchema.parse(args)
    if (name === 'workspace_read_image') return this.readImage(scope, path, signal)
    const result = await this.request(scope, 'read', path, signal)
    if (result.content === undefined) throw new Error('Expected a text file. Use workspace with action=read_image for images.')
    return { path, content: result.content }
  }

  async resolveFile(scope: ConversationScope, path: string, signal?: AbortSignal): Promise<string> {
    const result = await this.request(scope, 'read', path, signal)
    const data = result.data ?? (typeof result.content === 'string' ? Buffer.from(result.content).toString('base64') : undefined)
    if (data === undefined) throw new Error('Workspace returned no file content.')
    return `data:application/octet-stream;name=${encodeURIComponent(result.path?.split('/').pop() ?? 'workspace-file')};base64,${data}`
  }
}
