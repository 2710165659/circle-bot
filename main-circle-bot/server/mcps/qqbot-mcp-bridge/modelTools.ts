import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { groupTools } from '../../../shared/toolGroups.js'
import { dshTools } from '../../../shared/dshTools.js'

function compactSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(compactSchema)
  if (!schema || typeof schema !== 'object') return schema
  return Object.fromEntries(Object.entries(schema)
    .filter(([key]) => key !== '$schema' && key !== 'pattern')
    .map(([key, value]) => [key, compactSchema(value)]))
}

function modelTool(tool: AgentTool): AgentTool {
  if (tool.name.startsWith('mcp_')) return tool
  const parameters = compactSchema(tool.parameters) as Tool['inputSchema']
  const dsh = dshTools.find(item => item.name === tool.name)
  const properties = parameters.properties ?? {}
  if (dsh) delete properties.source
  if (tool.name === 'dsh_list_sessions') delete properties.workspaceId
  parameters.required = parameters.required?.filter(key => {
    const field = properties[key]
    return field && typeof field === 'object' && !('default' in field)
  })
  if (!parameters.required?.length) delete parameters.required
  return { ...tool, parameters, description: dsh?.description ?? tool.description }
}

export function modelTools(tools: AgentTool[]): AgentTool[] {
  return groupTools(tools).map(({ family, members }) => {
    const first = members[0]
    if (!family) return modelTool(first)
    const { name, description, selector, actions } = family
    const allowed = new Map(members.map(tool => [actions[tool.name], tool]))
    const schemas = members.map(tool => tool.parameters as Tool['inputSchema'])
    const properties = Object.assign({}, ...schemas.map(schema => schema.properties))
    const common = (schemas[0].required ?? []).filter(key => schemas.every(schema => schema.required?.includes(key)))
    const parameters = {
      type: 'object',
      properties: { [selector]: { type: 'string', enum: [...allowed.keys()] }, ...properties },
      required: [selector, ...common], additionalProperties: false,
    }
    return modelTool({
      ...first, name, label: name, description, parameters,
      execute: async (id, args, signal, onUpdate) => {
        const { [selector]: action, ...input } = args as Record<string, unknown>
        const tool = typeof action === 'string' && allowed.get(action)
        if (!tool) throw new Error(`Invalid or disabled ${name} ${selector}.`)
        return tool.execute(id, input, signal, onUpdate)
      },
    })
  })
}
