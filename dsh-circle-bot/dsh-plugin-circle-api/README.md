# Circle Bot DSH API

独立 DSH bundle，提供全局 API 鉴权及 Circle Bot 会话管理。所有 Web HTTP 路径与 WebSocket upgrade 都要求 `Authorization: Bearer <token>`，包含页面、静态资源、DSH 原生接口和 MCP。没有令牌时插件拒绝启用。鉴权通过 Node HTTP 服务器的统一事件入口执行，不依赖路由注册顺序。

## 启动

从项目根目录运行：

```powershell
$env:CIRCLE_DSH_API_TOKEN = '自行设置的高强度令牌'
./start.ps1
```

启动脚本安装两个本地插件，使用项目 `data/dsh-home` 和 `cicle-bot-profile`。插件单独安装可在目标档案目录执行 `npm install <本插件绝对路径> <MCP插件绝对路径>`，并将两个包按 Circle API、MCP 的顺序添加到 `dsh.profile.bundles`。

配置项 `token` 默认从 `CIRCLE_DSH_API_TOKEN` 读取，`home` 从 `DSH_HOME` 读取，必须为绝对路径。普通浏览器导航不会附带 Bearer 请求头；此档案用于 API 通信，浏览器访问也需要能注入该请求头的客户端或可信代理。插件不提供免鉴权页面或查询参数令牌。

## 工作区

工作区目录固定为 `$DSH_HOME/chat/<kind>-<appId>-<target>`，例如 `chat/group-123-abc`、`chat/private-123-user`。kind 区分群聊与私聊，appId 防止不同机器人账号的同名来源冲突。只允许字母、数字、下划线和连字符，创建后检查真实路径，阻止子目录符号链接越界。

通过宿主 `workspaceController.create` 注册工作区，通过 `sessionController.create` 创建并关联 DSH 会话。默认会话绑定持久化在 `$DSH_HOME/circle-bot/bindings`，不会与 DSH 的 `sessions` 事件存储目录混用。同一来源的并发创建串行处理；ensure 复用已有会话，显式新建会更新该来源的默认会话。新建传入 `idempotencyKey` 时，相同来源和键复用同一次创建结果。

## API

以下接口均为 POST JSON，均需 Bearer 请求头：

| 路径 | 请求 | 返回 |
| --- | --- | --- |
| `/circle-api/conversations/ensure` | `{source:{appId,kind,target}}` | `{sessionId,workspaceId,path}`，复用默认会话 |
| `/circle-api/sessions/create` | `{source,agentPreset?,idempotencyKey?}` | 新会话 `{sessionId,workspaceId,path}` |
| `/circle-api/sessions/list` | `{limit?,cursor?,workspaceId?}` | `{items,nextCursor}`，每页 1–100 条 |
| `/circle-api/tasks/read` | `{sessionId,requestId}` | 投递状态、所属 turn、结束原因、助手文本结果 |

任务结果只读取该 requestId 对应 turn 的助手文本；同一 turn 的 steering 请求可能共享结果。被清队列的请求标为 cancelled。审批或用户输入等待不视为完成。列表按创建时间和 ID 排序，游标分页不会因新会话插入而移动偏移量。

## 管理端配置

在根目录 `.env` 配置：

```dotenv
DSH_PORT=47999
CIRCLE_DSH_API_TOKEN=与DSH使用的令牌一致
```

在管理台添加 Streamable HTTP MCP，地址 `http://127.0.0.1:47999/mcp/circle-bot`，请求头 `Authorization: Bearer <同一个令牌>`，并给相应 BOT 配置授权 DSH 工具。已保存 DSH 工具目录的 MCP 条目也可作为自动创建的连接来源。

收到非机器人群聊或私聊消息后，即使没有触发模型回复，也会自动 ensure 对应来源工作区。工具省略 sessionId 时由管理端补齐当前来源 ID；新建会话后，后续省略 ID 的调用使用新的默认会话。其他 ID 可显式传入。

异步任务跟踪持久化在 Circle Bot SQLite 的 `dsh_tasks` 表。管理端每两秒检查待处理任务；结束后将状态、结束原因及结果作为独立事件送回原聊天的模型队列，模型通过 QQ 工具发送用户可见消息。投递失败保留并重试，重启后继续跟踪。进程在发送成功与落库之间崩溃时存在重复通知的可能。该机制由管理端消费 API 实现；独立第三方 MCP 客户端需自行调用 status/history，不依赖 MCP 通知扩展。

运行 `npm test` 检查鉴权、工作区创建/复用、分页和结果归属。尚未在真实 DSH 模型及 QQ 平台完成端到端联调。

管理端网页代理通过 `/circle-api/browser/session`（POST，仍需 API 鉴权）获取宿主原生浏览器认证入口，并在后端交换及保管认证 Cookie。浏览器从管理台的官方 DSH 图标打开代理，无需手工输入令牌。
