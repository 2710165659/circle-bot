import type { AgentEvent, StreamFn } from '@earendil-works/pi-agent-core'
import type { TrajectoryDetail, TrajectoryEvent } from '../../shared/Trajectory.js'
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
  return { sections, images, imageCount }
}

export class AgentTrajectory {
  private step = 0
  private prompt?: string
  private request?: { id: number; started: number; firstToken?: number; sections: Section[] }
  private storageFailed = false

  constructor(private readonly store: TrajectoryStore, private readonly ref: string, private readonly contextRefs: string[]) {}

  private save<T>(write: () => T) {
    if (this.storageFailed) return
    try { return write() }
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

  begin(model: Parameters<StreamFn>[0], context: Parameters<StreamFn>[1], newInputCount: number) {
    this.step++
    const system = context.messages.filter(message => message.role === 'system')
    const prompt = system.map(({ content }) => typeof content === 'string' ? content : content.map(block => block.text).join('')).join('\n\n')
    const previousPrompt = this.prompt ?? this.save(() => this.store.previousPrompt(this.contextRefs)) ?? ''
    if (prompt !== previousPrompt) this.append('prompt', prompt || '已清空', { sections: [{ label: '系统提示词', text: prompt }] })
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
        if (message.role !== 'user') continue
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
      if (thinking) this.append('thinking', thinking, { sections: [{ label: '模型思考', text: thinking }] })
      const output = content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
      if (output) this.append('output', output, { sections: [{ label: '模型输出', text: output }] })
      const status = stopReason === 'aborted' ? 'cancelled' : stopReason === 'error' ? 'error' : undefined
      const sections = [json('Token 用量', { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, reasoning: usage.reasoning, total: usage.totalTokens }),
        { label: '结束原因', text: stopReason }]
      if (responseModel) sections.push({ label: '实际响应模型', text: responseModel })
      if (errorMessage) sections.push({ label: '错误信息', text: errorMessage })
      this.finishRequest(status, sections)
    }
    if (event.type === 'tool_execution_start') {
      this.append('tool-call', event.toolName, { sections: [{ label: '工具', text: event.toolName }, json('调用参数', event.args), { label: '调用 ID', text: event.toolCallId }] })
    }
    if (event.type === 'tool_execution_end') {
      const { sections, images, imageCount } = toolDetail(event.result ?? {})
      const preview = sections[0]?.text || (imageCount ? `${imageCount} 张图片` : '空结果')
      this.append('tool-result', `${event.toolName} · ${preview}`, { sections: [{ label: '工具', text: event.toolName }, ...sections, { label: '调用 ID', text: event.toolCallId }], images: images.length ? images : undefined },
        { status: event.isError ? 'error' : undefined, durationMs: event.durationMs })
    }
  }

  failure(error: unknown, signal: AbortSignal) {
    const text = error instanceof Error ? error.message : String(error)
    const status = signal.aborted ? 'cancelled' : 'error'
    this.finishRequest(status, [{ label: '错误信息', text }])
    this.append('error', text, { sections: [{ label: '错误信息', text }] }, { status })
  }

  private finishRequest(status: TrajectoryEvent['status'], sections: Section[]) {
    const request = this.request
    if (!request) return
    this.request = undefined
    const duration = Math.round(performance.now() - request.started)
    if (request.firstToken !== undefined) sections.push({ label: '首个输出', text: `${Math.round(request.firstToken - request.started)} ms` })
    this.save(() => this.store.completeRequest(request.id, duration, status, { sections: [...request.sections, ...sections] }))
  }
}
