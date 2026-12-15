# Circle Bot 主服务

主服务接收 QQ 事件，按机器人账号、会话类型和 OpenID 维护模型上下文。管理台和模型工具共用同一套会话数据。

## 本地启动

在仓库根目录使用 PowerShell 7 和 Node.js `^24.22.3` 或 `>=26.13.1`。

```powershell
npm ci --prefix main-circle-bot
npm ci --prefix dsh-circle-bot
```

首次运行时参照 [环境配置](../.env.example) 创建 `.env`。执行 `./start.ps1`，打开脚本输出的管理台地址。初始密码为 `admin`，首次登录后设置新密码。执行 `./stop.ps1` 停止服务。

## 接通对话

1. 在「状态」添加 QQ 机器人，在「AI 配置 → 模型」保存模型并测试连接。
2. 在「会话配置」选择回复模型、触发条件和可用工具，启用群聊或私聊配置。自定义配置优先于对应兜底配置。
3. 需要子任务时启用 `dsh_send` 和工作区工具。上传 Skill 后在会话中勾选，下一次模型请求会同步资源。
4. 在「对话记录 → 模型上下文」核对实际请求。QQ 用户通过 `qq_send`、`qq_send_image` 和 `qq_send_file` 收到回复。

## 数据与调度

`CIRCLE_DATA_DIR` 下的 `config` 保存配置，`db/messages.sqlite` 保存消息、上下文、记忆和任务。同一来源的用户消息、后台完成事件和定时唤醒按到达顺序处理。

- `/stop` 停止当前工作并保留上下文。`/new` 清空模型上下文。长期记忆独立存储。
- [记忆工具](server/mcps/memory/tools.ts) `memory_*` 管理本会话的偏好。[定时任务工具](server/mcps/tasks/tools.ts) `task_*` 设置一次性模型唤醒。`qq_schedule_send` 到点直接投递预先指定的内容。

## 验证

在仓库根目录运行 `npm test --prefix main-circle-bot` 和 `npm run build --prefix main-circle-bot`。联调时单独指定数据目录、DSH 主目录和端口，设 `CIRCLE_QQ_EVENTS=off` 并接入本地模拟模型。

[管理台](ui/README.md) · [QQ SDK](server/qqbot-sdk/README.md) · [DSH 档案](../dsh-circle-bot/cicle-bot-profile/README.md)
