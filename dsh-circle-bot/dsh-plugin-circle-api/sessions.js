import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, realpath, readdir, lstat } from 'node:fs/promises'
import { resolve, join, relative, isAbsolute, sep } from 'node:path'
import { z } from 'zod'

export const sourceSchema = z.strictObject({ appId: z.string().regex(/^[\w-]{1,100}$/), kind: z.enum(['group', 'private']), target: z.string().regex(/^[\w-]{1,200}$/) })
export const createSchema = z.strictObject({ source: sourceSchema, reuse: z.boolean().default(false), idempotencyKey: z.string().min(1).max(500).optional(), agentPreset: z.string().min(1).optional() })
export const listSchema = z.strictObject({ limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional(), workspaceId: z.string().optional() })
export const taskSchema = z.strictObject({ sessionId: z.string().min(1), requestId: z.string().min(1) })

export class CircleSessions {
  chains = new Map()
  constructor(ctx, home) {
    this.ctx = ctx
    if (!home || !isAbsolute(home)) throw new Error('An absolute DSH_HOME is required.')
    this.home = resolve(home)
  }

  create(input) {
    const args = createSchema.parse(input)
    const key = createHash('sha256').update(JSON.stringify(args.source)).digest('hex')
    const operation = (this.chains.get(key) ?? Promise.resolve()).then(() => this.createLocked(args, key))
    const settled = operation.catch(() => {})
    this.chains.set(key, settled)
    void settled.then(() => { if (this.chains.get(key) === settled) this.chains.delete(key) })
    return operation
  }

  async createLocked({ source, reuse, agentPreset, idempotencyKey }, key) {
    const root = join(this.home, 'chat')
    await mkdir(root, { recursive: true })
    const path = join(root, `${source.kind}-${source.appId}-${source.target}`)
    await mkdir(path, { recursive: true })
    const [canonicalRoot, canonicalPath] = await Promise.all([realpath(root), realpath(path)])
    const child = relative(canonicalRoot, canonicalPath)
    if (!child || child.startsWith('..') || isAbsolute(child)) throw new Error('Conversation workspace escapes DSH_HOME/chat.')
    const { workspace } = await this.ctx.workspaceController.create({ path: canonicalPath })
    const directory = join(this.home, 'circle-bot', 'bindings')
    const file = join(directory, `${key}${idempotencyKey && !reuse ? '-' + createHash('sha256').update(idempotencyKey).digest('hex') : ''}.json`)
    if (reuse || idempotencyKey) {
      let saved
      try { saved = JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
      const entity = this.ctx.workspaceRegistry.get(workspace.workspaceId)
      if (saved && entity?.sessionIds.includes(saved.sessionId) && !this.ctx.workspaceRegistry.archivedSessionIds.includes(saved.sessionId)) return { ...saved, workspaceId: workspace.workspaceId, path: canonicalPath }
    }
    const created = await this.ctx.sessionController.create({ workspaceId: workspace.workspaceId, ...(agentPreset ? { agentPreset } : {}) })
    const result = { sessionId: created.sessionId, workspaceId: workspace.workspaceId, path: canonicalPath }
    await mkdir(directory, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    await writeFile(temporary, JSON.stringify(result), { mode: 0o600 })
    await rename(temporary, file)
    if (!reuse && idempotencyKey) {
      const active = join(directory, `${key}.json`)
      const activeTemporary = `${active}.${randomUUID()}.tmp`
      await writeFile(activeTemporary, JSON.stringify(result), { mode: 0o600 })
      await rename(activeTemporary, active)
    }
    return result
  }

  async list(input, signal) {
    const { limit, cursor, workspaceId } = listSchema.parse(input)
    let boundary
    if (cursor) {
      try { boundary = z.tuple([z.number().finite(), z.string()]).parse(JSON.parse(Buffer.from(cursor, 'base64url').toString())) } catch { throw new Error('Invalid session list cursor.') }
    }
    const workspace = workspaceId ? this.ctx.workspaceRegistry.get(workspaceId) : undefined
    if (workspaceId && !workspace) throw new Error('Workspace not found.')
    const rows = (await this.ctx.sessionQuery.listSessions(signal))
      .filter(row => row.header.cwd && row.header.origin !== 'subagent' && (!workspace || workspace.sessionIds.includes(row.header.id)))
      .map(({ header }) => ({ sessionId: header.id, path: header.cwd, createdAt: header.createdAt }))
      .sort((a, b) => b.createdAt - a.createdAt || b.sessionId.localeCompare(a.sessionId))
      .filter(row => !boundary || row.createdAt < boundary[0] || (row.createdAt === boundary[0] && row.sessionId.localeCompare(boundary[1]) < 0))
    const items = rows.slice(0, limit)
    const last = items.at(-1)
    return { items, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify([last.createdAt, last.sessionId])).toString('base64url') : null }
  }

  async assertSession({ source, sessionId }) {
    const binding = await this.create({ source, reuse: true })
    const workspace = this.ctx.workspaceRegistry.get(binding.workspaceId)
    if (!workspace?.sessionIds.includes(sessionId) || this.ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) throw new Error('Session does not belong to the current conversation workspace.')
  }

  async workspace(input) {
    const { source, path, content } = z.strictObject({ source: sourceSchema, path: z.string().optional(), content: z.boolean().default(false) }).parse(input)
    const binding = await this.create({ source, reuse: true })
    const root = await realpath(binding.path)
    const target = path ? resolve(root, path) : root
    const child = relative(root, target)
    if (child === '..' || child.startsWith('..' + sep) || isAbsolute(child)) throw new Error('Workspace path escapes current conversation.')
    const canonical = await realpath(target)
    const resolvedChild = relative(root, canonical)
    if (resolvedChild === '..' || resolvedChild.startsWith('..' + sep) || isAbsolute(resolvedChild)) throw new Error('Workspace path escapes current conversation.')
    const stat = await lstat(canonical)
    if (stat.isSymbolicLink()) throw new Error('Workspace symlinks are not supported.')
    if (content) {
      if (!stat.isFile() || stat.size > 1048576) throw new Error('Workspace file is missing or exceeds 1 MB.')
      const bytes = await readFile(canonical)
      const binary = bytes.includes(0)
      return { path: relative(root, canonical).split(sep).join('/'), content: binary ? undefined : bytes.toString('utf8'), data: bytes.toString('base64') }
    }
    if (!stat.isDirectory()) throw new Error('Workspace path is not a directory.')
    return (await readdir(canonical, { withFileTypes: true })).filter(entry => !entry.isSymbolicLink()).map(entry => ({ name: entry.name, path: relative(root, resolve(canonical, entry.name)).split(sep).join('/'), type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other' }))
  }

  async interrupt({ sessionId }) {
    const signal = new AbortController().signal
    const state = await this.ctx.sessionController.state({ sessionId }, signal)
    for (const item of state.queue ?? []) {
      try { await this.ctx.sessionController.updateQueue({ sessionId, itemId: item.id, action: { kind: 'remove' } }) }
      catch (error) { if (error.code !== 'session/queue-item-not-found') throw error }
    }
    const current = await this.ctx.sessionController.state({ sessionId }, signal)
    if (current.running) await this.ctx.sessionController.cancel({ sessionId })
    return { cancelled: current.running }
  }

  async task(input) {
    const { sessionId, requestId } = taskSchema.parse(input)
    const state = await this.ctx.sessionController.state({ sessionId }, new AbortController().signal)
    const { events } = await this.ctx.sessionQuery.readSession(sessionId)
    const message = events.find(event => event.type === 'user/message' && event.data.source?.rpcId === requestId)
    if (!message) {
      if (state.queue?.some(item => item.rpcId === requestId)) return { sessionId, requestId, status: 'queued', completed: false }
      const admitted = events.some(event => event.type === 'agent/inbox/spliced' && event.data.inserted?.some(item => item.source?.rpcId === requestId))
      return { sessionId, requestId, status: admitted ? 'cancelled' : 'not-found', completed: admitted, messages: [] }
    }
    const start = events.findLast(event => event.type === 'turn/start' && event.seq < message.seq)
    const end = events.find(event => event.type === 'turn/end' && event.seq > message.seq && event.data.turn === start?.data.turn)
    const replies = events.filter(event => event.type === 'assistant/message' && event.seq > message.seq && event.data.turn === start?.data.turn && (!end || event.seq < end.seq)).map(event => ({ seq: event.seq, text: event.data.message.content.filter(block => block.type === 'text').map(block => block.text).join('') }))
    return { sessionId, requestId, turnId: start?.data.turn ?? null, status: end ? end.data.reason.kind : 'running', completed: !!end, reason: end?.data.reason ?? null, messages: replies }
  }
}
