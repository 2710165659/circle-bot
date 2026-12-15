# QQ Bot SDK

从 [index.ts](index.ts) 导入 QQ 官方接口封装。发送目标使用当前机器人收到的群 OpenID 或用户 OpenID。

## 接收事件

1. 用 `QQEvents.receiver(handler)` 创建接收器。回调中的 `kind` 区分群聊与私聊，`targetOpenId` 标识本次会话。
2. WebSocket 使用 `QQGateway.connect` 并保留返回的关闭函数。Webhook 使用 `QQWebhook.receiver`，按原始请求体与签名头验签。
3. 同时开启两个入口时，主服务按账号、会话和平台消息 ID 去重。

## 发送消息

| 接口 | 用途 |
| --- | --- |
| `QQMessages.getCurrentUser` | 验证机器人账号 |
| `QQMessages.sendGroup`、`sendPrivate` | 向目标会话发送消息 |
| `QQMessages.sendImage` | 通过平台可访问的 URL 发送图片 |
| `QQOperations.upload`、`uploadLocal` | 上传媒体，取得发送富媒体消息所需的 `file_info` |

被动回复使用入站消息 ID 作为 `msg_id`。同一条消息的多次回复分别使用不同的 `msg_seq`。主动发送省略这两个字段。模型工具的来源校验、工作区读取和实际发送回执由 [QQBridge](../mcps/qqbot-mcp-bridge/QQBridge.ts) 处理。
