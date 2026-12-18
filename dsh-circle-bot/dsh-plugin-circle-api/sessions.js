import { taskResult } from './taskResult.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, rm, realpath, readdir, lstat } from 'node:fs/promises'
import { resolve, join, relative, isAbsolute, sep } from 'node:path'
import { z } from 'zod'

export const sourceSchema = z.strictObject({ appId: z.string().regex(/^[\w-]{1,100}$/), kind: z.enum(['group', 'private']), target: z.string().regex(/^[\w-]{1,200}$/) })
export const createSchema = z.strictObject({ source: sourceSchema, reuse: z.boolean().default(false), idempotencyKey: z.string().min(1).max(520).optional(), agentPreset: z.string().min(1).optional() })
export const listSchema = z.strictObject({ limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional(), workspaceId: z.string().optional() })
export const taskSchema = z.strictObject({ sessionId: z.string().min(1), requestId: z.string().min(1) })

export class CircleSessions {
  chains = new Map()
  constructor(ctx, home) {
    this.ctx = ctx
    if (!home) throw new Error('DSH_HOME is required.')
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

  async ensureWorkspace(input) {
    const source = sourceSchema.parse(input)
    const root = join(this.home, 'chat')
    await mkdir(root, { recursive: true })
    const path = join(root, `${source.kind}-${source.appId}-${source.target}`)
    await mkdir(path, { recursive: true })
    const [canonicalRoot, canonicalPath] = await Promise.all([realpath(root), realpath(path)])
    const child = relative(canonicalRoot, canonicalPath)
    if ((await lstat(path)).isSymbolicLink()) throw new Error('Workspace symlinks are not supported.')
    if (!child || child.startsWith('..') || isAbsolute(child)) throw new Error('Conversation workspace escapes DSH_HOME/chat.')
    const { workspace } = await this.ctx.workspaceController.create({ path: canonicalPath })
    return { workspaceId: workspace.workspaceId, path: canonicalPath }
  }

  async createLocked({ source, reuse, agentPreset, idempotencyKey }, key) {
    const workspace = await this.ensureWorkspace(source)
    const directory = join(this.home, 'circle-bot', 'bindings')
    const file = join(directory, `${key}${idempotencyKey && !reuse ? '-' + createHash('sha256').update(idempotencyKey).digest('hex') : ''}.json`)
    if (reuse || idempotencyKey) {
      let saved
      try { saved = JSON.parse(await readFile(file, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
      const entity = this.ctx.workspaceRegistry.get(workspace.workspaceId)
      if (saved && entity?.sessionIds.includes(saved.sessionId) && !this.ctx.workspaceRegistry.archivedSessionIds.includes(saved.sessionId)) return { ...saved, ...workspace }
    }
    const created = await this.ctx.sessionController.create({ workspaceId: workspace.workspaceId, ...(agentPreset ? { agentPreset } : {}) })
    const binding = JSON.stringify({ sessionId: created.sessionId })
    await mkdir(directory, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    await writeFile(temporary, binding, { mode: 0o600 })
    await rename(temporary, file)
    if (!reuse && idempotencyKey) {
      const active = join(directory, `${key}.json`)
      const activeTemporary = `${active}.${randomUUID()}.tmp`
      await writeFile(activeTemporary, binding, { mode: 0o600 })
      await rename(activeTemporary, active)
    }
    return { sessionId: created.sessionId, ...workspace }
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
      .map(({ header }) => ({ sessionId: header.id, path: workspace ? '.' : relative(this.home, header.cwd).split(sep).join('/'), createdAt: header.createdAt }))
      .sort((a, b) => b.createdAt - a.createdAt || b.sessionId.localeCompare(a.sessionId))
      .filter(row => !boundary || row.createdAt < boundary[0] || (row.createdAt === boundary[0] && row.sessionId.localeCompare(boundary[1]) < 0))
    const items = rows.slice(0, limit)
    const last = items.at(-1)
    return { items, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify([last.createdAt, last.sessionId])).toString('base64url') : null }
  }

  async assertSession({ source, sessionId }) {
    const binding = await this.ensureWorkspace(source)
    const workspace = this.ctx.workspaceRegistry.get(binding.workspaceId)
    if (!workspace?.sessionIds.includes(sessionId) || this.ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) throw new Error('Session does not belong to the current conversation workspace.')
  }

  async workspace(input) {
    const { source, path = '', content, write, encoding } = z.strictObject({
      source: sourceSchema, path: z.string().optional(), content: z.boolean().default(false), write: z.string().optional(),
      encoding: z.enum(['utf8', 'base64']).default('utf8'),
    }).parse(input)
    const binding = await this.ensureWorkspace(source)
    const root = await realpath(binding.path)
    const parts = path.split(/[\\/]/).filter(part => part && part !== '.')
    if (isAbsolute(path) || /^[\\/]/.test(path) || path.includes(':') || parts.includes('..')) throw new Error('Workspace path escapes current conversation.')
    let canonical = root
    const bytesToWrite = write === undefined ? undefined : Buffer.from(write, encoding)
    if (bytesToWrite && !parts.length) throw new Error('Provide a relative file path.')
    if (bytesToWrite && encoding === 'base64') {
      if (bytesToWrite.length > 16 * 1024 * 1024 || bytesToWrite.toString('base64') !== write) throw new Error('Provide up to 16 MB of base64-encoded data.')
    } else if (bytesToWrite && bytesToWrite.length > 1048576) throw new Error('Provide up to 1 MB of UTF-8 text.')
    for (const [index, part] of parts.entries()) {
      canonical = join(canonical, part)
      const last = index === parts.length - 1
      if (write !== undefined && !last) {
        try { await mkdir(canonical) } catch (error) { if (error.code !== 'EEXIST') throw error }
      }
      const item = await lstat(canonical).catch(error => {
        if (error.code === 'ENOENT' && write !== undefined && last) return
        throw error
      })
      if (item?.isSymbolicLink()) throw new Error('Workspace symlinks are not supported.')
      if (!last && !item.isDirectory()) throw new Error('Expected a workspace directory.')
    }
    if (bytesToWrite) {
      const temporary = join(canonical, '..', '.' + randomUUID() + '.tmp')
      try {
        await writeFile(temporary, bytesToWrite, { flag: 'wx', mode: 0o600 })
        await rename(temporary, canonical)
      } finally { await rm(temporary, { force: true }) }
      return { path: parts.join('/'), bytes: bytesToWrite.length }
    }
    const stat = await lstat(canonical)
    if (stat.isSymbolicLink()) throw new Error('Workspace symlinks are not supported.')
    if (content) {
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error('Workspace file is missing or exceeds 16 MB.')
      const bytes = await readFile(canonical)
      const binary = bytes.includes(0) || bytes.length > 1048576
      return { path: relative(root, canonical).split(sep).join('/'), content: binary ? undefined : bytes.toString('utf8'), data: bytes.toString('base64') }
    }
    if (!stat.isDirectory()) throw new Error('Workspace path is not a directory.')
    return (await readdir(canonical, { withFileTypes: true })).filter(entry => !entry.isSymbolicLink()).map(entry => ({ name: entry.name, path: relative(root, resolve(canonical, entry.name)).split(sep).join('/'), type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other' }))
  }

  async collectJob(id, owner, signal) {
    let job
    do {
      job = await this.ctx.jobs.wait(id, 60_000, owner, signal)
    } while (job.status === 'running' || job.status === 'stopping')
  }

  async interrupt({ sessionId, clearQueue = true, waitMs = 0 }, signal = new AbortController().signal) {
    const { sessionController, jobs } = this.ctx
    const collected = new Set()
    const failures = new Map()
    const stopJobs = () => {
      for (const job of jobs.list(sessionId)) {
        if (job.owner !== sessionId || collected.has(job.id) || failures.has(job.id)) continue
        if (job.status !== 'running' && job.status !== 'stopping') continue
        const collector = new AbortController()
        void this.collectJob(job.id, sessionId, collector.signal).catch(error => {
          if (!collector.signal.aborted) console.error('DSH job wait failed', error)
        })
        try {
          if (job.status === 'running') jobs.kill(job.id, sessionId, 'Interrupted by Circle Bot')
          collected.add(job.id)
        } catch (error) {
          collector.abort()
          failures.set(job.id, error)
        }
      }
    }
    signal.throwIfAborted()
    stopJobs()
    let removed = 0
    if (clearQueue) {
      const state = await sessionController.state({ sessionId }, signal)
      for (const item of state.queue ?? []) {
        signal.throwIfAborted()
        try {
          const result = await sessionController.updateQueue({ sessionId, itemId: item.id, action: { kind: 'remove' } })
          if (result.accepted) removed++
        } catch (error) {
          if (error.code !== 'session/queue-item-not-found') throw error
        }
      }
    }
    const state = await sessionController.state({ sessionId }, signal)
    const cancelled = state.running && (await sessionController.cancel({ sessionId })).accepted === true
    stopJobs()
    if (waitMs) {
      try { await sessionController.wait({ sessionId, timeoutMs: waitMs, afterSeq: state.cursor, maxMessages: 1 }, signal) }
      catch (error) {
        signal.throwIfAborted()
        if (error.code !== 'session/wait-timeout') throw error
      }
      stopJobs()
    }
    if (failures.size) throw failures.values().next().value
    return { cancelled, removed, background: collected.size }
  }

  async task(input) {
    const { sessionId, requestId } = taskSchema.parse(input)
    const { events } = await this.ctx.sessionQuery.readSession(sessionId)
    return taskResult(events, sessionId, requestId)
  }
}
