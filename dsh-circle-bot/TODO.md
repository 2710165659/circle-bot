## dsh插件

## 登录认证

网页端增加登录认证体系

## MCP支持

为circle-bot提供如下mcp：

| #   | 工具   | 作用     | 关键参数    | 返回    |
| --- | --- | --- | --- | --- |
| 1   | `dsh_send`       | 投递一条任务，立刻返回，不等模型                                                       | `prompt`、`idempotencyKey`、`mode`（`queue`/`steer`）、`images?` | `{ accepted, requestId, turnId, queuePosition, asOfSeq }`                              |
| 2   | `dsh_status`     | 读一次会话快照：在跑没、当前 turn/step、最后事件序号、队列条数、上一次 turn 怎么结束的 | `waitMs?`（长轮询，默认 0）                                      | `{ running, turn, lastEventSeq, inbox, lastTurn:{reason,failure?}, pendingApprovals }` |
| 3   | `dsh_history`    | 按 `sinceSeq` 增量拉消息，这也是**获取回复的唯一途径**                                 | `sinceSeq`、`role`、`includeToolCalls`、`maxCharsPerMessage`     | `{ messages[], nextSeq, hasMore, truncated }`                                          |
| 4   | `dsh_interrupt`  | 停当前 turn、清队列                                                                    | `clearQueue`、`waitMs`                                           | `{ cancelled, removed }`                                                               |
| 5   | `dsh_send_batch` | 一次性投递多条（排队），省往返                                                         | `prompts[]`、`idempotencyKey`                                    | 每条各自的 `requestId`                                                                 |

## MCP SKILL 管理

基于circle-bot管理端控制

## 入口移除（可选）

移除网页对话入口

## 工作区管理

自动添加群聊/私聊为工作区