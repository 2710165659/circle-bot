import type { Message } from '@earendil-works/pi-ai'

export interface ConversationRun {
  prompt(message: Message, inputs: Message[], memory?: Message): void
  append(messages: Message[]): void
  interrupt: Promise<void>
  background(task: Promise<unknown>, toolName: string, taskId: string): void
  cleanup(action: () => Promise<void>): void
}
