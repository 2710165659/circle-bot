# DSH MCP 服务

通过 Streamable HTTP 在 `/mcp/circle-bot` 提供以下工具。连接使用与 [Circle API](../dsh-plugin-circle-api/README.md) 一致的 Bearer 令牌。主服务注入当前 QQ 来源，将会话操作限制在对应工作区。

## 执行任务

| 工具 | 用法 |
| --- | --- |
| `dsh_send` | 传入 `prompt` 和 `idempotencyKey`。省略 `sessionId` 时新建会话，续聊时指定已有 ID |
| `dsh_send_batch` | 使用 `prompts` 提交一批任务，整批共用一个会话 |
| `dsh_new_session` | 显式创建会话，可携带首条 `prompt` |

每个独立任务使用新键。重试时保持键和请求内容一致，批量任务部分成功后重试会复用已接收的请求。提交回执中的 `requestId` 用于匹配完成事件。

## 查看与中断

| 工具 | 用途 |
| --- | --- |
| `dsh_list_sessions` | 使用 `nextCursor` 翻页查看当前工作区会话 |
| `dsh_status` | 查看状态，可传 `waitMs` 等待空闲 |
| `dsh_history` | 按顺序读取消息。查询进度时用 `role: "assistant"` 获取回复、正在生成的正文和工具概况 |
| `dsh_interrupt` | 中断当前轮及本会话的后台任务，可同时清空待处理请求 |

运行中，`progress` 给出当前轮次、步骤、工具调用总数、进行中与失败次数以及最近 5 次调用状态。`progress.partial` 是可能变化的临时正文，不推进 `nextSeq`。用 `sinceSeq` 接续上一页的 `nextSeq` 读取已写入的消息。需要工具参数和结果时使用 `role: "all"` 或 `"tool"` 并开启 `includeToolCalls`。

任务完成后，主服务将结果作为系统事件放回原会话，无需轮询。交付文件时让子 Agent 返回相对路径，再由工作区工具核对并通过 QQ 发送。
