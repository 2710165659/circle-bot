# DSH MCP

通过无状态 Streamable HTTP 暴露七个 DSH 工具，默认端点 `/mcp/circle-bot`。需先启用 `@local/dsh-plugin-circle-api`，安装和鉴权配置见 [Circle API](../dsh-plugin-circle-api/README.md)。所有请求使用相同 Bearer API 令牌。

| 工具 | 参数 | 返回及行为 |
| --- | --- | --- |
| `dsh_new_session` | `idempotencyKey`, `source?`, `agentPreset?`, `prompt?` | 创建会话，返回 sessionId、workspaceId、path；带 prompt 时异步投递并附上 requestId 和投递状态。相同来源与键重试复用会话 |
| `dsh_list_sessions` | `limit?=20`, `cursor?`, `workspaceId?` | 分页返回 `{items,nextCursor}`，limit 为 1–100 |
| `dsh_send` | `sessionId?`, `prompt`, `idempotencyKey`, `mode?=queue`, `images?` | 立即返回 `{sessionId,accepted,requestId,turnId,queuePosition,asOfSeq}`，不等待模型 |
| `dsh_status` | `sessionId?`, `waitMs?=0` | 执行状态、当前 turn/step、事件序号、队列长度、上次结束原因及待审批状态 |
| `dsh_history` | `sessionId?`, `sinceSeq?=-1`, `role?=all`, `includeToolCalls?=false`, `maxCharsPerMessage?=20000` | `{messages,nextSeq,hasMore,truncated}`，持久化消息增量读取 |
| `dsh_interrupt` | `sessionId?`, `clearQueue?=false`, `waitMs?=0` | 清理快照中的队列项并请求中断当前运行，返回 `{cancelled,removed}` |
| `dsh_send_batch` | `sessionId?`, `prompts`, `idempotencyKey` | 按顺序投递 1–100 条队列任务，每项返回 sessionId 和 requestId |

`source` 为 `{appId,kind:group|private,target}`。Circle Bot 从实际消息来源自动注入，独立 MCP 客户端新建时需要显式提供。`dsh_status`、`dsh_history` 和 `dsh_interrupt` 省略 `sessionId` 时使用来源的默认会话绑定。插件 config.sessionId 仅作为直接客户端的可选默认值。

`images` 为 `{mediaType,data,name?}[]`，data 使用标准 base64，不含 data URL 前缀。支持 PNG、JPEG、WebP、GIF。

发送仅确认接收，不代表完成。turnId 在用户消息已进入 turn 时返回，否则为 null。队列位置为 1 起始，0 表示已不在队列中。mode 可为 queue 或 steer。幂等键仅用于重试相同参数；批量重试保持完整数组及顺序，错误正文中的 accepted 和 failedIndex 标识部分成功。

waitMs 范围 0–300000，等待至空闲、需要输入或超时。取消确认不保证执行已停止，可再查询状态。

历史从 sinceSeq=-1 开始，用 nextSeq 继续。每页最多 100 条消息、200000 个正文字符。hasMore 为 true 时继续拉取。过滤掉的事件仍推进游标；单条截断的尾部不会在下一页恢复。role 支持 user、assistant、tool、all；不输出 reasoning，关闭工具调用会同时过滤助手内嵌调用块。历史来自持久化日志，不代表当前模型上下文轨迹。每次仍加载完整日志。

Circle Bot 会持久跟踪 send/batch/new_session 的请求，完成后把状态和结果自动推给原聊天模型，无需模型反复轮询。独立 MCP 客户端仍通过 status/history 查询。

模块分为 tools.js 参数定义、session.js 调用逻辑、history.js 历史投影、http.js 协议入口。在 `dsh-circle-bot` 目录运行 `npm ci` 和 `npm test`；测试包括 MCP SDK 真实 HTTP 客户端。

Circle Bot 通过 source 绑定当前工作区。dsh_send 省略 sessionId 时创建独立会话，dsh_send_batch 整批共用一个新会话。显式传入同一工作区的 sessionId 可以续聊。每个独立任务使用新的 idempotencyKey，重试沿用原键。
