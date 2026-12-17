# Circle Bot 开发约定

## 代码与模块

- 代码不写注释。通过命名、类型和文件边界表达职责。按当前协议实现，避免历史兼容分支。
- `main-circle-bot/ui/src` 放 Vue 页面、组件和组合函数，`shared` 放两端共用的类型与规则。
- `server/http` 处理管理端鉴权、路由和写入串行化，`services` 编排 QQ 事件与模型回复，`custom-agent` 负责会话队列与模型调用，`mcps` 封装工具协议，`storage` 管理持久化和文件。
- `dsh-circle-bot` 使用 npm workspaces 和一份锁文件。插件按 API、MCP、网页、模型、Skill 拆分，`cicle-bot-profile` 负责组合。项目固定使用 `@deepseek-ai/dsh@0.3.0-rc.2`。

## 会话与调度

- 模型输入、工具回执和系统事件中的时间统一用 `beijingTime` 输出为带 `+08:00` 的 ISO 8601 时间。管理台按北京时间显示和编辑定时任务，调度和排序按实际时刻计算。
- 以 `appId + kind + target` 标识来源。群聊、私聊、不同机器人账号各自拥有队列、模型上下文和 DSH 工作区。工具的来源由服务端从 QQ 消息注入，传入的会话 ID 必须归属当前工作区。
- 同一来源按 FIFO 串行调度。空闲时立即处理首条消息。每轮从队首一次取出所有连续的用户消息，按到达顺序保留独立的 `user` 消息、引用和附件，只请求一次模型。以该批最后一条消息作为 QQ 回复和执行轨迹的来源，`newInputCount` 记录实际消息条数。命令、后台完成事件和定时唤醒各自独立执行，分隔前后的用户消息。
- 普通工具启动时已有事件排队，或等待期间收到新事件，工具转入后台。工具调用后紧跟工具结果，每个调用 ID 对应一条回执，后台执行的回执包含 `running` 和 `taskId`。所有回执写完后再追加排队的用户消息，随回执一起提交给模型。后台任务结束后用相同 `taskId` 追加 `system` 事件，待本轮所有后台任务结束再释放运行资源。
- `qq_send`、`qq_send_image`、`qq_send_file` 始终等待真实发送结果。模型普通文本仅在内部使用。`/stop` 保留上下文，`/new` 清空上下文，两者都取消本来源的待处理任务并丢弃迟到结果。
- 对话记录中的模型上下文直接读取 `GroupAgent.context` 和 SQLite `model_contexts`，按模型消息顺序呈现系统提示词、工具定义、输入、调用及结果。禁止从 QQ 历史或执行日志拼接上下文。
- 收到消息时只确保工作区存在。`dsh_send` 省略 `sessionId` 时新建会话，`dsh_send_batch` 整批共用一个新会话。续聊显式提供 `sessionId`。独立任务使用新 `idempotencyKey`，重试沿用原键。

## Skill

- ZIP 先查根目录 `SKILL.md`，仅当根目录只有一个文件夹时再查其直属 `SKILL.md`。文件名忽略大小写，支持资源保留相对路径。
- 配置通过 ID 引用，按名称挂载到 `$DSH_HOME/chat/<kind>-<appId>-<target>/skills/<name>/SKILL.md`。同步只替换或清理带 `.circle-skill` 标记的受管目录，保留手动安装的 Skill。
- DSH 自动加载当前工作区 `skills` 下的 Skill，设置页按工作区展示可用项和全局来源。

## 管理台

- 同一页面避免重复显示导航项、标签和内容标题。页面操作放在顶栏右侧，编辑会话配置使用独立弹窗草稿，取消时丢弃草稿。
- 新增、编辑、删除、切换成功后优先由列表、表单或控件体现结果。仅在页面无法直接体现结果时于操作位置提供反馈，避免重复成功提示。
- 桌面和手机都要检查导航、弹窗、长文本、空状态与滚动。对话列表与消息区独立滚动，切换会话时避免展示上一会话的数据。

## 运行与验证

在仓库根目录操作。使用 Node.js `^24.22.3` 或 `>=26.13.1` 和 PowerShell 7。首次安装执行 `npm ci --prefix main-circle-bot` 和 `npm ci --prefix dsh-circle-bot`。按 `.env.example` 配置本地 `.env`，用 `./start.ps1` 启动，用 `./stop.ps1` 停止。

```powershell
npm test --prefix main-circle-bot
npm test --prefix dsh-circle-bot
npm run build --prefix main-circle-bot
git diff --check
```

联调时使用独立的 `CIRCLE_DATA_DIR`、`DSH_HOME` 和端口。用 `CIRCLE_QQ_EVENTS=off` 和本地模拟模型验证收发逻辑。修改 DSH 插件时检查真实 RC2 的登录入口、工作区隔离、新建、续聊和重试。
