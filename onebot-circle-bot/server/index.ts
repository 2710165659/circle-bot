import type { EventMode } from '../shared/ManagementStatus.js'
import { AIConfig } from './custom-agent/AIConfig.js'
import { ConversationConfig } from './custom-agent/ConversationConfig.js'
import { GroupAgent } from './custom-agent/GroupAgent.js'
import { MessageStore } from './qqbot-mcp-bridge/MessageStore.js'
import { ScheduledMessages } from './qqbot-mcp-bridge/ScheduledMessages.js'
import { MCPConfig, mcpToolKey } from './qqbot-mcp-bridge/MCPConfig.js'
import { qqTools } from './qqbot-mcp-bridge/tools.js'
import { BotConfig } from './config/BotConfig.js'
import { createManagementServer } from './http/management.js'
import { loadWebAssets } from './http/WebAssets.js'
import { createBot } from './services/bot.js'
import { ConversationDirectory } from './storage/ConversationDirectory.js'
import { SkillLibrary } from './storage/SkillLibrary.js'

const mode = process.env.CIRCLE_QQ_EVENTS ?? 'websocket'
const modes: readonly string[] = ['websocket', 'webhook', 'both', 'off'] satisfies EventMode[]
if (!modes.includes(mode)) throw new Error('Invalid CIRCLE_QQ_EVENTS')
const port = Number(process.env.CIRCLE_UI_PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid CIRCLE_UI_PORT')

const assets = process.argv.includes('--dev') ? new Map() : await loadWebAssets()

const conversationConfig = new ConversationConfig()
const store = new MessageStore()
const schedules = new ScheduledMessages(store)
const mcpConfig = new MCPConfig()
const migratedTools = await mcpConfig.load()
const defaultTools = Object.fromEntries(qqTools.map(tool => [mcpToolKey('qq', tool.name), ['group', 'private']]))
await conversationConfig.load(migratedTools ?? defaultTools)
if (migratedTools) {
  await conversationConfig.write()
  await mcpConfig.write()
}
const skillLibrary = new SkillLibrary()

const aiConfig = new AIConfig()
await aiConfig.load()
const groupAgent = new GroupAgent()

const botConfig = new BotConfig()
await botConfig.load()
const directory = new ConversationDirectory(store.db)
const bot = createBot({ botConfig, aiConfig, conversationConfig, groupAgent, mcpConfig, schedules, store, mode: mode as EventMode })
const server = createManagementServer({ assets, aiConfig, bot, botConfig, conversationConfig, directory, groupAgent, mcpConfig, skillLibrary, store })

server.listen(port, '127.0.0.1', () => {
  bot.startEvents()
  console.log(`Circle Bot 管理台 http://127.0.0.1:${port}`)
})

function stop() {
  bot.stop()
  server.close()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
