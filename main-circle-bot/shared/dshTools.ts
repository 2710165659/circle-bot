export const dshTools = [
  { name: 'dsh_new_session', description: 'Start a DSH session in this workspace with an optional initial task.' },
  { name: 'dsh_list_sessions', description: 'List sessions in this workspace using cursor pagination.' },
  { name: 'dsh_send', description: 'Delegate a task to a DSH subagent. Omit sessionId for new tasks. Completion is reported automatically.' },
  { name: 'dsh_status', description: 'Inspect execution status or wait for a session to become idle.' },
  { name: 'dsh_history', description: 'Use role=assistant for replies and live progress. Resume from nextSeq. includeToolCalls adds full details.' },
  { name: 'dsh_interrupt', description: 'Interrupt the active turn and session background jobs, optionally clearing queued requests.' },
  { name: 'dsh_send_batch', description: 'Queue a batch in one new session or provide sessionId for a follow-up.' },
] as const
