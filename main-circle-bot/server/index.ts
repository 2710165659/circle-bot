import { ModelContextStore } from './storage/ModelContextStore.js'
import './config/paths.js'
import { DshWebProxy } from './http/DshWebProxy.js'
import { listenHost, publicOrigin } from './http/publicOrigin.js'
import { DshIntegration } from './mcps/dsh/DshIntegration.js'
import type { EventMode } from '../shared/ManagementStatus.js'
import { AIConfig } from './custom-agent/AIConfig.js'
import { BotConfig as BotRuntimeConfig } from './custom-agent/BotConfig.js'
import { GroupAgent } from './custom-agent/GroupAgent.js'
import { MessageStore } from './mcps/qqbot-mcp-bridge/MessageStore.js'
import { ScheduledMessages } from './mcps/qqbot-mcp-bridge/ScheduledMessages.js'
import { MCPConfig } from './mcps/qqbot-mcp-bridge/MCPConfig.js'
import { BotConfig } from './config/BotConfig.js'
import { createManagementServer } from './http/management.js'
import { ManagementAuth } from './http/ManagementAuth.js'
import { LiveUpdates } from './http/LiveUpdates.js'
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
const auth = new ManagementAuth()
await auth.load()

const store = new MessageStore()
const schedules = new ScheduledMessages(store)
const mcpConfig = new MCPConfig()
await mcpConfig.load()
const skillLibrary = new SkillLibrary()

const aiConfig = new AIConfig()
await aiConfig.load()
const botRuntimeConfig = new BotRuntimeConfig()
await botRuntimeConfig.load(aiConfig, skillLibrary)
const updates = new LiveUpdates()
const groupAgent = new GroupAgent(scope => updates.publish(scope, 'trajectory'), new ModelContextStore(store.db))

const botConfig = new BotConfig()
await botConfig.load()
const directory = new ConversationDirectory(store.db)
const dsh = new DshIntegration(store.db, mcpConfig)
const bot = createBot({ dsh, accountConfig: botConfig, aiConfig, botConfig: botRuntimeConfig, groupAgent, mcpConfig, schedules, skillLibrary, store, updates, mode: mode as EventMode })
const dshWeb = new DshWebProxy(auth, mcpConfig)
const dshWebPort = Number(process.env.CIRCLE_DSH_WEB_PORT ?? 48000)
if (!Number.isInteger(dshWebPort) || dshWebPort < 0 || dshWebPort > 65535 || (!dshWebPort && publicOrigin)) throw new Error('Invalid CIRCLE_DSH_WEB_PORT')
await dshWeb.listen(dshWebPort)
const server = createManagementServer({ dshWeb, assets, auth, aiConfig, botRuntimeConfig, bot, botConfig, directory, groupAgent, mcpConfig, skillLibrary, store, updates })

server.listen(port, process.argv.includes('--dev') ? '127.0.0.1' : listenHost, () => {
  bot.startEvents()
  console.log(`Circle Bot 管理台 http://127.0.0.1:${port}`)
})

function stop() {
  void dshWeb.close()
  bot.stop()
  server.close()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
