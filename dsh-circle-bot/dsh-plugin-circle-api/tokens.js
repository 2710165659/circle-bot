import { z } from 'zod'
import { join, relative, sep } from 'node:path'

const counts = z.object({ input: z.int(), output: z.int(), cacheRead: z.int(), cacheWrite: z.int(), requests: z.int() })
const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0 }

function add(current = zero, sample, sign = 1) {
  return {
    input: current.input + sign * sample.input,
    output: current.output + sign * sample.output,
    cacheRead: current.cacheRead + sign * sample.cacheRead,
    cacheWrite: current.cacheWrite + sign * sample.cacheWrite,
    requests: current.requests + sign * sample.requests,
  }
}

export const tokenProjection = {
  key: 'circleDailyTokens',
  stateVersion: 1,
  stateSchema: z.object({
    inherited: z.int(), days: z.record(z.string(), counts),
    last: z.object({ turn: z.int(), step: z.int(), date: z.string(), sample: counts }).nullable(),
  }),
  init: (_header, inherited) => ({ inherited, days: {}, last: null }),
  apply(state, event) {
    if (event.seq < state.inherited) return state
    const { type, data } = event
    if (!['assistant/message', 'assistant/attempt', 'llm/retry-started'].includes(type)) return state
    const { turn, step } = data
    const previous = state.last?.turn === turn && state.last?.step === step ? state.last : null
    if (type === 'llm/retry-started') return previous ? { ...state, last: null } : state
    const usage = data.usage ?? data.stream?.findLast(item => item.type === 'chunk' && item.chunk.type === 'usage')?.chunk.usage
    if (!usage) return state
    const sample = {
      input: usage.inputTokens, output: usage.outputTokens,
      cacheRead: usage.cacheReadTokens ?? 0, cacheWrite: usage.cacheWriteTokens ?? 0, requests: 1,
    }
    const date = new Date(event.time + 8 * 3_600_000).toISOString().slice(0, 10)
    const days = { ...state.days }
    if (previous) days[previous.date] = add(days[previous.date], previous.sample, -1)
    days[date] = add(days[date], sample)
    return { ...state, days, last: { turn, step, date, sample } }
  },
}

export function createTokenActivity(ctx, home, projection) {
  const cached = new Map()
  const root = join(home, 'chat')

  async function sessionDays({ header, revision }) {
    const live = ctx.sessions.get(header.id)
    if (live) return projection.stateOf(live).days
    const saved = cached.get(header.id)
    if (saved && revision === saved.revision) return saved.days
    const observation = await ctx.sessionQuery.observeSession(header.id, { projectionMode: 'none' })
    try {
      const { days } = observation.data.getStates([tokenProjection.key]).states[tokenProjection.key]
      if (observation.revision) cached.set(header.id, { revision: observation.revision, days })
      return days
    } finally { observation[Symbol.dispose]() }
  }

  return async ({ appId, dates }) => {
    const totals = new Map(dates.map(date => [date, zero]))
    const sessions = new Map()
    for (const item of await ctx.sessionPersistence.list()) sessions.set(item.header.id, item)
    for (const session of ctx.sessions.list()) sessions.set(session.id, session)
    for (const id of cached.keys()) if (!sessions.has(id)) cached.delete(id)
    for (const session of sessions.values()) {
      if (!session.header.cwd) continue
      const workspace = relative(root, session.header.cwd).split(sep)[0]
      if (!workspace.startsWith(`group-${appId}-`) && !workspace.startsWith(`private-${appId}-`)) continue
      const days = await sessionDays(session)
      for (const date of dates) {
        if (days[date]) totals.set(date, add(totals.get(date), days[date]))
      }
    }
    return [...totals].map(([date, day]) => ({ date, ...day, total: day.input + day.output + day.cacheRead + day.cacheWrite }))
  }
}
