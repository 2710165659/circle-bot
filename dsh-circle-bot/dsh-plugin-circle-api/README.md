# Circle API

为 [Circle Bot 主服务](../../main-circle-bot/README.md) 提供 DSH 工作区、会话与任务接口。HTTP 和 WebSocket 使用主服务自动生成并持久化的内部令牌校验 Bearer 请求。管理台通过受控代理打开原生网页。

## 请求

接口均使用 `POST` 和 JSON，请求路径统一以 `/circle-api/` 开头。`source` 包含 `appId`、`kind`（`group` 或 `private`）和 `target`，由主服务从 QQ 来源生成。

| 路径 | 主要输入 | 用途 |
| --- | --- | --- |
| `browser/session` | 空对象 | 获取原生网页登录入口 |
| `conversations/ensure` | `source` | 确保工作区存在 |
| `sessions/create` | `source`、可选 `idempotencyKey` | 新建会话，同键重试复用原结果 |
| `sessions/list` | `workspaceId`、`cursor`、`limit` | 分页读取会话 |
| `sessions/interrupt` | `sessionId` | 清理排队请求并中断当前轮和会话后台任务 |
| `tokens` | `appId`、七个北京时间日期 `dates` | 统计机器人工作区每天的模型用量 |
| `tasks/read` | `sessionId`、`requestId` | 查询对应轮次的状态与回复 |
| `workspace/list` | `source`、可选 `path` | 列出目录 |
| `workspace/read` | `source`、`path` | 读取字节和可用的文本内容 |
| `workspace/write` | `source`、`path`、`write`、可选 `encoding` | 默认写入最多 1 MB 的 UTF-8 文本，`base64` 写入最多 16 MB 的二进制文件 |

## 工作区

`path` 使用相对路径。文件读取上限为 16 MiB，最多 1 MiB 的文本文件还会返回 `content`。写入会创建缺失的父目录。上级路径和符号链接会被拒绝。工作区命名与插件加载顺序见 [运行档案](../cicle-bot-profile/README.md)。
