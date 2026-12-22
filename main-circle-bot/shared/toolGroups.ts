interface ToolFamily {
  name: string
  description: string
  selector: 'type' | 'action'
  actions: Record<string, string>
}

const families: ToolFamily[] = [
  {
    name: 'qq_send', selector: 'type',
    description: 'Deliver one QQ message now. Use text for Markdown, source for an image or file.',
    actions: { qq_send: 'text', qq_send_image: 'image', qq_send_file: 'file' },
  },
  {
    name: 'qq_schedule', selector: 'action',
    description: 'Schedule direct QQ delivery with send_at and message. Update or cancel by ref.',
    actions: { qq_schedule_send: 'create', qq_schedule_update: 'update', qq_schedule_list: 'list', qq_schedule_cancel: 'cancel' },
  },
  {
    name: 'memory', selector: 'action',
    description: 'Manage conversation preferences. Use content to add or update, id to update or delete.',
    actions: { memory_list: 'list', memory_add: 'add', memory_update: 'update', memory_delete: 'delete' },
  },
  {
    name: 'task', selector: 'action',
    description: 'Schedule a model wake-up with at and prompt. Update or delete by id.',
    actions: { task_create: 'create', task_list: 'list', task_update: 'update', task_delete: 'delete' },
  },
  {
    name: 'workspace', selector: 'action',
    description: 'Use relative paths. List defaults to root. Read text or images, write replaces UTF-8 content.',
    actions: { workspace_list: 'list', workspace_write: 'write', workspace_read_image: 'read_image', workspace_read: 'read' },
  },
]

export function groupTools<T extends { name: string; description?: string }>(tools: readonly T[], builtin = true) {
  const groups = new Map<string, { family?: ToolFamily; members: T[] }>()
  for (const tool of tools) {
    const family = builtin ? families.find(item => Object.hasOwn(item.actions, tool.name)) : undefined
    const name = family?.name ?? tool.name
    const group = groups.get(name) ?? { family, members: [] as T[] }
    group.members.push(tool)
    groups.set(name, group)
  }
  return [...groups].map(([name, group]) => ({ ...group, name, description: group.family?.description ?? group.members[0].description }))
}

export function serviceGroup(id: string, name: string) {
  return ['image', 'workspace', 'memory', 'tasks'].includes(id) ? { id: 'builtin:extensions', name: '扩展功能' } : { id, name }
}
