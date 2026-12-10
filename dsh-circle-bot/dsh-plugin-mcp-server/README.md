# DSH 会话 MCP 插件

将一个已存在的 DSH 会话暴露为五个 MCP 工具，使用宿主现有 Web 监听器提供无状态 Streamable HTTP 服务，默认地址为 `/mcp/circle-bot`。

## 安装

在插件目录执行 `npm ci`，可执行 `npm test` 验证。插件使用 DSH 宿主的 `sessionController`、`sessionQuery`、`webServer` 服务。

以本仓库的档案为例，将档案放入 `$DSH_HOME/profiles/cicle-bot-profile` 后，在该档案目录执行以下命令，把路径替换为本仓库实际插件路径：

```powershell
npm install 'E:/MyCodes/circle-bot/dsh-circle-bot/dsh-plugin-mcp-server'
```

在档案 `package.json` 的 `dsh.profile.bundles` 数组末尾添加 `@local/dsh-plugin-mcp-server`。安装依赖本身不会启用 bundle。插件的 `cordis.patch.yml` 会插入 `dsh-plugin-mcp-server` 配置行；通过插件设置或档案自己的 patch 覆盖其配置：

```yaml
- id: dsh-plugin-mcp-server
  config:
    sessionId: session-实际会话ID
    path: /mcp/circle-bot
    token: 自行设置的令牌
```

重新启动该档案，客户端连接 `http://127.0.0.1:47999/mcp/circle-bot`，请求头配置 `Authorization: Bearer 自行设置的令牌`。端口取宿主实际端口。

插件不自动创建会话、不修改正在运行的档案；`sessionId` 必须指向已有会话。当前仓库中的档案仍保留原有 bundle 配置，安装与启用按以上步骤完成。

## 配置

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `sessionId` | 空 | 目标会话 ID；未配置时工具返回错误 |
| `path` | `/mcp/circle-bot` | 宿主 Web 服务上的绝对路径，不含查询参数 |
| `token` | 空 | 非空时校验 Bearer 令牌；空值表示无需认证 |

## 工具

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `dsh_send` | `prompt`, `idempotencyKey`, `mode`, `images?` | 立即返回投递确认 `{ accepted, requestId, turnId, queuePosition, asOfSeq }`，不等待模型完成。`mode` 为 `queue` 或 `steer` |
| `dsh_status` | `waitMs?` | 返回 `{ running, turn, lastEventSeq, inbox, lastTurn, pendingApprovals }`；等待直到会话空闲、需要输入或超时，不返回回复正文 |
| `dsh_history` | `sinceSeq`, `role`, `includeToolCalls`, `maxCharsPerMessage` | 唯一的回复读取入口，返回 `{ messages, nextSeq, hasMore, truncated }` |
| `dsh_interrupt` | `clearQueue`, `waitMs` | 先删除快照中的待处理输入，再请求取消当前运行，返回 `{ cancelled, removed }`；可等待空闲或需要输入 |
| `dsh_send_batch` | `prompts`, `idempotencyKey` | 按顺序投递 1–100 条队列任务，返回每条的 `{ requestId }` |

`images` 为 `{ mediaType, data, name? }[]`，`data` 为不带 data URL 前缀的标准 base64，支持 PNG、JPEG、WebP、GIF。

`accepted` 仅表示投递已接收；`turnId` 在对应用户消息已进入 turn 时返回所属 turn，否则为 `null`。`queuePosition` 为快照中的 1 起始位置，0 表示该请求已不在待处理队列中。快照可能在接收后继续变化。

`waitMs` 为 0–300000 的整数，0 表示不等待；`dsh_status` 默认为 0。取消确认不保证执行已经停止，调用后可通过 `dsh_status` 确认。清队列时已被执行器取走的项不计入 `removed`；操作期间新加入的项不在本次清理范围内。上游错误和等待取消会作为 MCP 工具错误返回。

`dsh_history` 从 `sinceSeq: -1` 开始，之后将 `nextSeq` 作为下一次游标。`role` 为 `user`、`assistant`、`tool` 或 `all`。每页最多 100 条非空消息、200000 个正文字符；`hasMore` 为 true 时立即继续拉取。过滤掉的事件仍推进游标。`maxCharsPerMessage` 为 1–100000 的整数，超出部分截断并置 `truncated: true`，该消息尾部不会在下一页补发。关闭 `includeToolCalls` 会同时隐藏工具事件与助手消息内的工具调用块；不输出 reasoning 块。

历史来源是完整持久化事件日志，不是会话当前模型上下文的轨迹列表。每次读取仍会加载完整日志，分页限制控制返回体大小。

单条与批量投递使用不同的确定性请求 ID 空间，幂等去重由 DSH 持久化的请求回执负责。同一个键仅用于重试完全相同的请求；批量重试时保持整个数组内容和顺序一致。批量不是事务，部分失败的 MCP 错误正文包含 `accepted` 和 `failedIndex`，可用原始参数重试。

## 验证范围

测试覆盖五个工具、参数校验、增量分页、批量重试、中断时序和等待错误，以及真实 MCP SDK 客户端经本地 HTTP 完成初始化、列出工具、认证与调用。DSH 事件结构和服务调用已对照本机安装包源码核对；尚未将插件加载到实际运行的 DSH 档案并执行模型任务。
