import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'
import type { MCPConfig } from '../qqbot-mcp-bridge/MCPConfig.js'
import { dshConnection } from '../dsh/connection.js'

export class WorkspaceIntegration {
  constructor(private readonly config: Pick<MCPConfig, 'entries'>) {}

  private connection(scope: ConversationScope) {
    const connection = dshConnection(this.config.entries)
    if (!connection) throw new Error('DSH 工作区服务未配置。')
    return connection
  }

  async list(scope: ConversationScope, inputPath = '') {
    const connection = this.connection(scope)
    const response = await fetch(new URL('/circle-api/workspace/list', connection.base), { method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: scope, path: inputPath }), signal: AbortSignal.timeout(30000) })
    const result = await response.json() as { error?: string; [key: string]: unknown }
    if (!response.ok) throw new Error(result.error ?? '无法列出工作区文件。')
    return result
  }

  async read(scope: ConversationScope, path: string) {
    const connection = this.connection(scope)
    const response = await fetch(new URL('/circle-api/workspace/read', connection.base), { method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: scope, path }), signal: AbortSignal.timeout(30000) })
    const result = await response.json() as { error?: string; [key: string]: unknown }
    if (!response.ok) throw new Error(result.error ?? '无法读取工作区文件。')
    return result
  }

  async resolveFile(scope: ConversationScope, path: string, signal?: AbortSignal): Promise<string> {
    const connection = this.connection(scope)
    const response = await fetch(new URL('/circle-api/workspace/read', connection.base), { method: 'POST', headers: { ...connection.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: scope, path }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) })
    const result = await response.json() as { error?: string; data?: string; content?: string; path?: string }
    if (!response.ok) throw new Error(result.error ?? '无法读取工作区文件。')
    const data = result.data ?? (typeof result.content === 'string' ? Buffer.from(result.content).toString('base64') : undefined)
    if (data === undefined) throw new Error('工作区未返回文件内容。')
    return `data:application/octet-stream;name=${encodeURIComponent(result.path?.split('/').pop() ?? 'workspace-file')};base64,${data}`
  }
}
