import { createHash } from 'node:crypto'
import { currentTurn, lastTurn, historyPage, liveProgress } from './history.js'
import { parseToolArguments } from './tools.js'

function stableRequestId(key, operation, index = null) {
  return `dsh-mcp:${createHash('sha256').update(JSON.stringify([operation, key, index])).digest('hex')}`
}

function promptContent(prompt, images = []) {
  return [{ type: 'text', text: prompt }, ...images.map(image => ({ type: 'image', ...image }))]
}

function sessionTools(controller, query, sessionId, models) {
  const id = () => {
    if (!sessionId) throw new Error('Configure sessionId before calling DSH MCP tools.')
    return sessionId
  }
  const readState = signal => controller.state({ sessionId: id() }, signal)
  const readLog = async () => (await query.readSession(id())).events
  const wait = async (state, waitMs, signal) => {
    if (!waitMs) return state
    try {
      return (await controller.wait({ sessionId: id(), timeoutMs: waitMs, afterSeq: state.cursor, maxMessages: 1 }, signal)).state
    } catch (error) {
      signal.throwIfAborted()
      if (error?.code !== 'session/wait-timeout') throw error
      return readState(signal)
    }
  }
  const admit = async (args, requestId, signal) => {
    signal.throwIfAborted()
    if (models) await models.prepare(id())
    signal.throwIfAborted()
    const result = await controller.prompt({ requestId, sessionId: id(), mode: args.mode, content: promptContent(args.prompt, args.images) }, signal)
    if (result.accepted !== true) throw new Error('DSH did not accept the prompt.')
  }

  return async (name, input = {}, signal = new AbortController().signal) => {
    const args = parseToolArguments(name, input)
    signal.throwIfAborted()
    if (name === 'dsh_send') {
      const requestId = stableRequestId(args.idempotencyKey, name)
      await admit(args, requestId, signal)
      const state = await readState(signal)
      const events = (await readLog()).filter(event => event.seq <= state.cursor)
      const index = state.queue?.findIndex(item => item.rpcId === requestId) ?? -1
      const message = events.find(event => event.type === 'user/message' && event.data?.source?.rpcId === requestId)
      const start = message && events.findLast(event => event.type === 'turn/start' && event.seq < message.seq)
      return { sessionId: id(), accepted: true, requestId, turnId: start?.data?.turn ?? null, queuePosition: index + 1, asOfSeq: state.cursor }
    }
    if (name === 'dsh_send_batch') {
      const results = []
      for (const [index, prompt] of args.prompts.entries()) {
        const requestId = stableRequestId(args.idempotencyKey, name, index)
        try {
          await admit({ prompt, mode: 'queue' }, requestId, signal)
        } catch (error) {
          throw new Error(JSON.stringify({ message: error instanceof Error ? error.message : String(error), accepted: results, failedIndex: index }), { cause: error })
        }
        results.push({ requestId, sessionId: id() })
      }
      return results
    }
    if (name === 'dsh_status') {
      const state = await wait(await readState(signal), args.waitMs, signal)
      const events = (await readLog()).filter(event => event.seq <= state.cursor)
      return { running: state.running, turn: currentTurn(events), lastEventSeq: state.cursor, inbox: state.queue?.length ?? 0, lastTurn: lastTurn(events), pendingApprovals: state.pendingInput.filter(item => item === 'approval') }
    }
    if (name === 'dsh_history') {
      const state = await readState(signal)
      let attempt
      if (state.running && ['all', 'assistant'].includes(args.role)) {
        const address = { kind: 'session', sessionId: id() }
        for await (const snapshot of controller.follow({ address, assistantStream: true, maxMessages: 1 }, signal)) {
          if (snapshot.cursor === state.cursor) attempt = snapshot.assistantStream?.activeAttempt
          break
        }
      }
      const events = (await readLog()).filter(event => event.seq <= state.cursor)
      const progress = state.running ? liveProgress(events, args, attempt) : undefined
      return { ...historyPage(events, args), running: state.running, progress }
    }
  }
}

export function createSessionTools(controller, query, defaultSessionId = '', sessions, models) {
  return async (name, input = {}, signal = new AbortController().signal) => {
    const args = parseToolArguments(name, input)
    if (name === 'dsh_list_sessions') {
      if (!sessions) throw new Error('Enable the Circle API plugin to list sessions.')
      const { source, ...filter } = args
      if (source) {
        const binding = await sessions.ensureWorkspace(source)
        if (filter.workspaceId && filter.workspaceId !== binding.workspaceId) throw new Error('Workspace does not belong to the current conversation.')
        filter.workspaceId = binding.workspaceId
      }
      return sessions.list(filter, signal)
    }
    if (name === 'dsh_new_session') {
      if (!sessions || !args.source) throw new Error('A conversation source is required to create a session.')
      if (args.prompt && !args.idempotencyKey) throw new Error('idempotencyKey is required with prompt.')
      const created = await sessions.create({ source: args.source, reuse: false, agentPreset: args.agentPreset, idempotencyKey: `${name}:${args.idempotencyKey}` })
      const session = { sessionId: created.sessionId, workspaceId: created.workspaceId, path: '.' }
      if (!args.prompt) return session
      const sent = await sessionTools(controller, query, created.sessionId, models)('dsh_send', { prompt: args.prompt, idempotencyKey: args.idempotencyKey, mode: 'queue' }, signal)
      return { ...session, ...sent }
    }
    let sessionId = args.sessionId ?? defaultSessionId
    if (args.source) {
      if (!sessions) throw new Error('Enable the Circle API plugin to resolve the conversation workspace.')
      const source = args.source
      if (args.sessionId) {
        await sessions.assertSession({ source, sessionId })
      } else if (name === 'dsh_send' || name === 'dsh_send_batch') {
        const created = await sessions.create({ source, reuse: false, idempotencyKey: `${name}:${args.idempotencyKey}` })
        sessionId = created.sessionId
      } else {
        sessionId = (await sessions.create({ source, reuse: true })).sessionId
      }
    }
    if (name === 'dsh_interrupt') {
      if (!sessionId || !sessions) throw new Error('A DSH session and the Circle API plugin are required to interrupt work.')
      return sessions.interrupt({ sessionId, clearQueue: args.clearQueue, waitMs: args.waitMs }, signal)
    }
    return sessionTools(controller, query, sessionId, models)(name, args, signal)
  }
}
