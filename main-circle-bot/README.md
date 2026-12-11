Nodejs后端
## DSH 执行器

在根目录 `.env` 设置 `DSH_PORT=47999` 和 `CIRCLE_DSH_API_TOKEN`，并在 MCP 管理中添加 `/mcp/circle-bot` 的 Streamable HTTP 连接，配置相同的 Bearer 请求头。DSH 档案需启用 Circle API 与 MCP 两个本地插件。

收到群聊或私聊消息会自动创建/复用来源工作区与会话。工作区位于 `$DSH_HOME/chat/<kind>-<appId>-<target>`。模型调用 DSH 工具时可省略 sessionId，由管理端自动补齐；也可使用新建工具返回的 ID。异步任务完成后，状态和结果会回到原聊天模型队列，模型使用 QQ 发送工具回复。任务跟踪持久化，失败可重试。

详细安装和接口约定见 [DSH Circle API](../dsh-circle-bot/dsh-plugin-circle-api/README.md)。

## 统一启动与数据目录

从仓库根目录使用 `./start.ps1`，从根目录 `.env` 加载环境变量，同时启动 DSH 精简 profile、管理端服务和 Vite dev 页面。已启动时自动重启；完成后只显示管理台地址。使用 `./stop.ps1` 停止脚本管理的全部服务；没有运行中服务时会报出明确提示，不执行停止操作。子项目内的 start/stop 脚本已移除。

`.env.example` 提供配置模板。`CIRCLE_DATA_DIR=./data` 指定管理数据目录，`DSH_HOME=./data/dsh-home` 指定 DSH 数据目录，两个相对路径都以仓库根目录解析。管理台后端端口为 `CIRCLE_UI_PORT`，dev 页面端口为 `CIRCLE_WEB_PORT`，DSH 端口为 `DSH_PORT`。`CIRCLE_DSH_WEB_PORT=0` 表示网页代理自动选择空闲本地端口。

`CIRCLE_DSH_API_TOKEN` 和 `CIRCLE_DSH_MCP_TOKEN` 分别供两个插件使用；由于 MCP 同时经过全局鉴权，两者设置为相同值。令牌只在环境变量中配置。运行日志与进程状态位于 `.local/runtime`。

右上角头像左侧的官方 DSH 图标打开经过鉴权的网页代理。代理保留 DSH 根资源路径、流式 HTTP 与 WebSocket，支持原生页面操作，API 令牌和 DSH 原生浏览器认证 Cookie 均保留在后端。管理台登出后新的代理请求也会失效。

DSH 现为内置 MCP，默认与 QQ 发送、DeepSeek 一起显示在 MCP 页面，无需添加连接或发现工具。地址来自 `DSH_PORT`，认证来自 `CIRCLE_DSH_API_TOKEN`；BOT 配置可直接勾选七个 DSH 工具。DSH 图标在新窗口打开网页，保留管理台原页面。

用户插话优先于工具续接：工具执行期间收到符合触发条件的 QQ 消息，会立即发起独立的高优先级模型请求，并在 hint 中标记“用户插话，应当优先回复用户”。正在执行的工具继续运行，返回结果后再请求模型；续接上下文包含期间新增的用户消息与已发送回复。同一聊天的模型请求串行调度，用户请求优先于等待中的工具续接，不打断已经开始的模型响应。

`/new` 会立即取消当前 QQ 聊天的模型请求、MCP 调用和待处理输入，并清空上下文；其他聊天不受影响。DSH 任务完成回调采用同样的可插话调度；重置会话时停止该聊天的旧 DSH 任务跟踪，并请求清队列、中断执行。取消后迟到的结果不再重新进入模型。

`/stop` 停止当前聊天的模型请求、工具调用及待处理任务，保留上下文，之后可以继续对话。与 `/new` 一样，需要在 BOT 配置的全局命令中启用，群聊中仅 @ 机器人时生效。已经在外部服务完成的操作无法撤销；DSH 会收到清队列和中断请求，旧任务完成通知会停止跟踪。
