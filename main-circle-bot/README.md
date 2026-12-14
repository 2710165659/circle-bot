# Circle Bot 管理端

## DSH 执行器

项目通过内置 MCP 连接 DSH `0.3.0-rc.2`。在会话配置的「可用工具」中勾选需要的 DSH 工具。

收到群聊或私聊消息时，自动创建或复用 `$DSH_HOME/chat/<kind>-<appId>-<target>` 工作区。`dsh_send` 省略 `sessionId` 时新建会话，`dsh_send_batch` 整批共用一个新会话。显式指定同一工作区的 `sessionId` 可续聊。每项独立任务使用新 `idempotencyKey`，重试时沿用原键。完成结果自动送回原聊天的模型队列。

在 Skill 库上传 Markdown、ZIP 或 `.skill` 包。在会话配置中勾选后，下一次模型调用会按名称同步到工作区 `skills/<name>/SKILL.md`。DSH 设置的「Skill」页可查看全局和工作区 Skill。

详细安装和接口约定见 [DSH Circle API](../dsh-circle-bot/dsh-plugin-circle-api/README.md)。

## 统一启动与数据目录

从仓库根目录使用 `./start.ps1`，从根目录 `.env` 加载环境变量，同时启动 DSH 精简 profile、管理端服务和 Vite dev 页面。已启动时自动重启；完成后只显示管理台地址。使用 `./stop.ps1` 停止脚本管理的全部服务；没有运行中服务时会报出明确提示，不执行停止操作。子项目内的 start/stop 脚本已移除。

`.env.example` 提供配置模板。`CIRCLE_DATA_DIR=./data` 指定管理数据目录，`DSH_HOME=./data/dsh-home` 指定 DSH 数据目录，两个相对路径都以仓库根目录解析。管理台后端端口为 `CIRCLE_UI_PORT`，dev 页面端口为 `CIRCLE_WEB_PORT`，DSH 端口为 `DSH_PORT`。`CIRCLE_DSH_WEB_PORT=0` 表示网页代理自动选择空闲本地端口。

`CIRCLE_DSH_API_TOKEN` 和 `CIRCLE_DSH_MCP_TOKEN` 分别供两个插件使用；由于 MCP 同时经过全局鉴权，两者设置为相同值。令牌只在环境变量中配置。运行日志与进程状态位于 `.local/runtime`。

右上角头像左侧的官方 DSH 图标打开经过鉴权的网页代理。代理保留 DSH 根资源路径、流式 HTTP 与 WebSocket，支持原生页面操作，API 令牌和 DSH 原生浏览器认证 Cookie 均保留在后端。管理台登出后新的代理请求也会失效。

## 会话与消息

`/new` 会立即取消当前 QQ 聊天的模型请求、MCP 调用和待处理输入，并清空上下文；其他聊天不受影响。DSH 任务完成回调采用同样的可插话调度；重置会话时停止该聊天的旧 DSH 任务跟踪，并请求清队列、中断执行。取消后迟到的结果不再重新进入模型。

`/stop` 停止当前聊天的模型请求、工具调用及待处理任务，保留上下文，之后可以继续对话。与 `/new` 一样，需要在会话配置的全局命令中启用，群聊中仅 @ 机器人时生效。已经在外部服务完成的操作无法撤销；DSH 会收到清队列和中断请求，旧任务完成通知会停止跟踪。

模型上下文保存在 SQLite 的 `model_contexts` 表中，重启后恢复。对话记录的「模型上下文」可查看当前系统提示词、工具定义、模型输入、工具调用参数和结果，也可切换到完整 JSON。

每个聊天使用独立的 FIFO 队列。用户消息和后台完成事件串行交给模型。普通工具等待期间收到新事件时，调用转为后台执行，先返回一条 `running` 回执，完成后通过 `system` 事件提供结果。

`qq_send`、`qq_send_image`、`qq_send_file` 始终同步等待实际发送结果。模型普通文本仅供内部使用。
