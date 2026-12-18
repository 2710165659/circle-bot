import type { Message, SystemMessage } from '@earendil-works/pi-ai'
import type { BackgroundResult, BackgroundTasks } from './BackgroundTasks.js'

export interface ConversationRun {
  prompt(prompts: SystemMessage[], inputs: Message[]): void
  append(messages: Message[]): void
  interrupt: Promise<void>
  tasks: BackgroundTasks
  background(task: Promise<BackgroundResult>, toolName: string, callId: string, startedAt: number): string
  cleanup(action: () => Promise<void>): void
}
