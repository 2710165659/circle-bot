import { z } from 'zod'
import { maxMemoryLength } from '../../../shared/conversationData.js'
import type { ConversationData } from '../../storage/ConversationData.js'
import type { ConversationScope } from '../qqbot-mcp-bridge/MessageStore.js'

const id = z.uuid()
const content = z.string().trim().min(1).max(maxMemoryLength)
const empty = z.strictObject({})
const byId = z.strictObject({ id })
const addMemory = z.strictObject({ content })
const updateMemory = z.strictObject({ id, content })

export const memoryPolicy = 'Prioritize lasting instructions about your persona, tone, wording, formatting, how to help, and when to speak or stay silent. Keep user facts only when useful for future replies. Avoid secrets, transient requests and duplicates.'
export const memoryTools = [
  { name: 'memory_list', description: 'List memories for this conversation before changing them.', schema: empty },
  { name: 'memory_add', description: 'Remember a preference in this conversation. ' + memoryPolicy, schema: addMemory },
  { name: 'memory_update', description: 'Replace an existing memory by ID when preferences change. ' + memoryPolicy, schema: updateMemory },
  { name: 'memory_delete', description: 'Forget a memory in this conversation by ID.', schema: byId },
]

export function callMemoryTool(data: ConversationData, scope: ConversationScope, name: string, args: unknown) {
  switch (name) {
    case 'memory_list':
      empty.parse(args)
      return { memories: data.modelMemories(scope) }
    case 'memory_add': return data.addMemory(scope, addMemory.parse(args).content)
    case 'memory_update': {
      const { id, content } = updateMemory.parse(args)
      return data.updateMemory(scope, id, content)
    }
    case 'memory_delete': return data.deleteMemory(scope, byId.parse(args).id)
    default: throw new Error('Unknown memory tool.')
  }
}
