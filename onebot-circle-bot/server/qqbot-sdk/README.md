# QQBot SDK

这个 TypeScript 模块封装 QQ 官方平台的群聊和私聊收发。SDK 的发送目标使用 QQ 事件返回的群或用户 OpenID。

## 收发接口

- `QQMessages.sendGroup`、`QQMessages.sendPrivate` 发送消息。文本使用 `msg_type: 0`。被动回复传入入站消息的 `id` 作为 `msg_id`，同一条消息的多次回复分别传递 `msg_seq`。省略回复字段时使用平台的主动发送规则。
- `QQMessages.sendImage` 接收 QQ 平台可访问的图片 URL，先取得 `file_info`，再发送富媒体消息。
- `QQEvents.receiver` 生成统一入口，可同时传给 `QQGateway.connect` 和 `QQWebhook.receiver`。网关返回关闭函数。Webhook 使用原始请求体、`X-Signature-Ed25519` 和 `X-Signature-Timestamp`，调用方将返回值作为 JSON 回包。
- `QQMessages.getCurrentUser` 查询认证账号资料。`QQApi` 负责申请和复用 AccessToken。

```ts
import { QQApi, QQEvents, QQGateway, QQMessages } from './qqbot-sdk/index.js'

const api = new QQApi({ appId, clientSecret })
const receive = QQEvents.receiver(({ kind, targetOpenId, message }) => {
  console.log(kind, targetOpenId, message.id)
})
const disconnect = QQGateway.connect(api, receive)

await QQMessages.sendGroup(api, groupOpenId, { msg_type: 0, content: '收到', msg_id: groupMessageId })
await QQMessages.sendImage(api, 'private', userOpenId, imageUrl, { msg_id: privateMessageId })
```

[QQ 机器人官方开发文档](https://bot.q.qq.com/wiki/develop/api-v2/)
