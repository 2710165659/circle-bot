import type { AgentEvent, StreamFn } from '@earendil-works/pi-agent-core'
import type { SystemMessage } from '@earendil-works/pi-ai'
import type { TrajectoryDetail, TrajectoryEvent } from '../../shared/Trajectory.js'
import { modelOutputSections } from '../../shared/trajectoryResponse.js'
import type { TrajectoryStore } from '../storage/TrajectoryStore.js'

type Section = TrajectoryDetail['sections'][number]
type Images = NonNullable<TrajectoryDetail['images']>

function json(label: string, value: unknown): Section {
  return { label, text: JSON.stringify(value, null, 2) ?? '', code: true }
}

function textSection(label: string, text: string): Section {
  return { label, text, code: /^\s*[\[{]/.test(text) }
}

function toolDetail(result: { content?: unknown; details?: unknown }) {
  const sections: Section[] = []
  const images: Images = []
  let imageCharacters = 0
  let imageCount = 0
  for (const block of Array.isArray(result.content) ? result.content : []) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      sections.push(textSection('返回内容', block.text))
    }
    if (block?.type !== 'image') continue
    imageCount++
    if (typeof block.data !== 'string' || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(block.mimeType)) continue
    const size = imageCharacters + block.data.length
    if (size > 7_000_000) continue
    imageCharacters = size
    images.push({ mimeType: block.mimeType, data: block.data })
  }
  if (imageCount > images.length) sections.push({ label: '图片', text: `另有 ${imageCount - images.length} 张图片未保存预览。` })
  if (result.details !== undefined && !sections.length && !images.length) sections.push(json('返回详情', result.details))
  if (!sections.length && !images.length) sections.push({ label: '返回内容', text: '空结果' })
  return { sections, images: images.length ? images : undefined }
}

export class AgentTrajectory {
  private step = 0
  private prompt?: string
  private request?: { id: number; started: number; firstToken?: number; sections: Section[] }
  private readonly toolCalls = new Map<string, { id: number; started: number; sections: Section[] }>()
  private storageFailed = false

  constructor(private readonly store: TrajectoryStore, private readonly ref: string, private readonly contextRefs: string[], private readonly onChange: () => void = () => {}) {}

  private save<T>(write: () => T) {
    if (this.storageFailed) return
    try {
      const result = write()
      this.onChange()
      return result
    }
    catch {
      this.storageFailed = true
      console.error('无法写入模型执行轨迹。')
    }
  }

  private append(kind: TrajectoryEvent['kind'], preview: string, detail: TrajectoryDetail, meta: Pick<TrajectoryEvent, 'status' | 'durationMs'> = {}) {
    return this.save(() => this.store.append(this.ref, { kind, preview, step: this.step || undefined, ...meta }, detail))
  }

  command(text: string) {
    this.append('command', text, { sections: [{ label: '命令', text }] })
  }

  begin(model: Parameters<StreamFn>[0], context: Parameters<StreamFn>[1], newInputCount: number, system: SystemMessage[]) {
    this.step++
    const promptSections = system.map(({ content, toolsAdded }, index) => ({
      label: toolsAdded ? '工具与回复规则' : index ? '全局记忆' : '基础提示词',
      text: typeof content === 'string' ? content : content.map(block => block.text).join(''),
    }))
    const prompt = promptSections.map(section => section.text).join('\n\n')
    const previousPrompt = this.prompt ?? this.save(() => this.store.previousPrompt(this.contextRefs)) ?? ''
    if (prompt !== previousPrompt) this.append('prompt', prompt || '已清空', { sections: promptSections })
    this.prompt = prompt
    const tools = system.flatMap(message => message.toolsAdded ?? [])
    const sections = [
      { label: '模型', text: `${model.id} · ${model.api}` },
      { label: '上下文', text: `${context.messages.length} 条上下文消息，${tools.length} 个可用工具` },
    ]
    if (this.step === 1 && newInputCount > 0) {
      const texts: string[] = []
      let images = 0
      for (const message of context.messages.slice(-newInputCount)) {
        if (message.role !== 'user' && message.role !== 'system') continue
        if (typeof message.content === 'string') texts.push(message.content)
        else for (const block of message.content) {
          if (block.type === 'text') texts.push(block.text)
          if (block.type === 'image') images++
        }
      }
      if (texts.some(Boolean)) sections.push(textSection('本步输入', texts.filter(Boolean).join('\n\n')))
      if (images) sections.push({ label: '输入图片', text: `${images} 张` })
    }
    if (tools.length) sections.push(json('工具定义', tools))
    const id = this.append('request', model.id, { sections })
    if (id !== undefined) this.request = { id, started: performance.now(), sections }
  }

  event(event: AgentEvent) {
    if (event.type === 'message_update' && this.request && this.request.firstToken === undefined &&
      ['text_delta', 'thinking_delta', 'toolcall_delta'].includes(event.assistantMessageEvent.type)) {
      this.request.firstToken = performance.now()
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const { content, stopReason, usage, errorMessage, responseModel } = event.message
      const thinking = content.flatMap(block => block.type === 'thinking' && !block.redacted ? [block.thinking] : []).join('\n\n')
      const output = content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
      const toolNames = content.flatMap(block => block.type === 'toolCall' ? [block.name] : [])
      const status = stopReason === 'aborted' ? 'cancelled' : stopReason === 'error' ? 'error' : undefined
      const sections = [...modelOutputSections(output, toolNames),
        json('Token 用量', { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, reasoning: usage.reasoning, total: usage.totalTokens }),
        { label: '结束原因', text: stopReason }]
      if (thinking.trim()) sections.unshift({ label: '模型思考', text: thinking })
      if (responseModel) sections.push({ label: '实际响应模型', text: responseModel })
      if (errorMessage) sections.push({ label: '错误信息', text: errorMessage })
      this.finishRequest(status, sections)
    }
    if (event.type === 'tool_execution_start') {
      const sections = [{ label: '工具', text: event.toolName }, json('调用参数', event.args), { label: '调用 ID', text: event.toolCallId }]
      const id = this.append('tool-call', event.toolName, { sections })
      if (id !== undefined) this.toolCalls.set(event.toolCallId, { id, started: performance.now(), sections })
    }
    if (event.type === 'tool_execution_end') {
      this.finishToolCall(event.toolCallId, toolDetail(event.result ?? {}), event.isError ? 'error' : undefined, event.durationMs)
    }
  }

  failure(error: unknown, signal: AbortSignal) {
    const text = error instanceof Error ? error.message : String(error)
    const status = signal.aborted ? 'cancelled' : 'error'
    this.finishRequest(status, [{ label: '错误信息', text }])
    for (const id of this.toolCalls.keys()) this.finishToolCall(id, { sections: [{ label: '错误信息', text }] }, status)
    this.append('error', text, { sections: [{ label: '错误信息', text }] }, { status })
  }

  private finishToolCall(id: string, detail: TrajectoryDetail, status?: TrajectoryEvent['status'], durationMs?: number) {
    const call = this.toolCalls.get(id)
    if (!call) return
    this.toolCalls.delete(id)
    const duration = durationMs ?? performance.now() - call.started
    this.save(() => this.store.complete(call.id, duration, status, { sections: [...call.sections, ...detail.sections], images: detail.images }))
  }

  private finishRequest(status: TrajectoryEvent['status'], sections: Section[]) {
    const request = this.request
    if (!request) return
    this.request = undefined
    const duration = Math.round(performance.now() - request.started)
    if (request.firstToken !== undefined) sections.push({ label: '首字时长', text: `${Math.round(request.firstToken - request.started)} ms` })
    this.save(() => this.store.complete(request.id, duration, status, { sections: [...request.sections, ...sections] }))
  }
}
