export const dshTools = [
  { name: 'dsh_new_session', description: '在当前工作区新建会话，可同时提交首个异步任务。' },
  { name: 'dsh_list_sessions', description: '分页查看当前工作区的会话。' },
  { name: 'dsh_send', description: '默认新建会话。传入 sessionId 可续聊，任务完成后自动回传结果。' },
  { name: 'dsh_status', description: '查看执行状态，或等待会话空闲。' },
  { name: 'dsh_history', description: '按顺序读取会话消息和任务回复。' },
  { name: 'dsh_interrupt', description: '请求中断执行，可同时清空排队任务。' },
  { name: 'dsh_send_batch', description: '整批任务在同一个新会话中排队。传入 sessionId 可续聊。' },
] as const
