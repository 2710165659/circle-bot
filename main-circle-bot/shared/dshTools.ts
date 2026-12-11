export const dshTools = [
  { name: 'dsh_new_session', description: 'Open a new conversation session and optionally submit an asynchronous task.' },
  { name: 'dsh_list_sessions', description: 'List sessions with cursor pagination.' },
  { name: 'dsh_send', description: 'Submit asynchronously. Completion status and results arrive automatically as a system event; polling is unnecessary.' },
  { name: 'dsh_status', description: 'Read execution state or wait for idle.' },
  { name: 'dsh_history', description: 'Read incremental messages and task replies.' },
  { name: 'dsh_interrupt', description: 'Cancel execution and optionally clear queued tasks.' },
  { name: 'dsh_send_batch', description: 'Submit multiple queued tasks in order.' },
] as const
