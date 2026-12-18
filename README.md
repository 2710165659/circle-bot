<h1 align="center">
  <img src="main-circle-bot/ui/public/logo.svg" width="40" align="center" alt="">
  Circle Bot
</h1>

<p align="center">让每个 QQ 群聊和私聊都有自己的 AI 助手</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white">
  <img alt="DeepSeek Harness" src="https://img.shields.io/badge/DeepSeek%20Harness-7945C6?style=flat-square&amp;logo=deepseek&amp;logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-087F67?style=flat-square&amp;logo=docker&amp;logoColor=white">
</p>

Circle Bot 是一款可自行部署的 QQ 智能机器人，提供网页管理台，目前仅支持 QQ 官方机器人接入。

## 项目特点

- **独立会话**　不同机器人、群聊和私聊各有独立的消息队列与模型上下文。
- **回复规则**　按会话自定义模型和提示词，支持全部消息、仅 @、关键词和正则触发。
- **工具配置**　群聊和私聊可分别设置默认工具，也可为指定群或联系人单独配置。
- **对话记录**　查看完整模型上下文，追踪每次工具调用及其结果。
- **长期记忆**　按会话保存偏好，开启新对话后仍可使用。
- **定时任务**　按计划唤醒模型，执行指定任务。
- **定时消息**　定时发送文字、图片或文件。
- **能力扩展**　通过 MCP 接入外部工具，按会话加载 Skill。
- **隔离执行**　DeepSeek Harness（DSH）在独立容器中运行。各会话共享该环境，AI 可[跨工作区读写文件](docs/features.md#运行环境)。

[查看功能说明与管理台截图](docs/features.md)

### 会话调度与后台任务

空闲时，机器人立即处理第一条消息。模型生成期间收到的连续消息会按原顺序一起提交给模型。即使用户连续补充 5 条要求，下一轮也只需请求一次模型。

普通工具启动时若已有消息排队，或执行期间收到新消息，任务会转入后台。下一次请求先列出工具回执，再按顺序附上用户消息。机器人可先回复插话，待任务完成后继续处理结果。发送消息时始终等待 QQ 确认。[查看两种调度场景](docs/features.md#会话调度与后台任务)

```mermaid
sequenceDiagram
    participant U as QQ
    participant B as Circle Bot
    participant T as 图片生成任务
    U->>B: 请求生成图片
    B->>T: 开始生成
    U->>B: 追问进度
    Note over B,T: 图片生成转入后台
    B-->>U: 回复当前进度
    T-->>B: 生成结果进入原会话队列
    B->>U: 发送图片
    U-->>B: 确认发送结果
```

## Docker 首次部署与更新

从 [GitHub Releases](https://github.com/2710165659/circle-bot/releases) 下载同一版本的 `compose.yaml`、`circlebot.tar.gz` 和 `circlebot-dsh.tar.gz`（Linux amd64）。首次部署和每次更新都先将这 3 个文件上传到服务器的同一部署目录，更新时覆盖原文件并保留 `circle-bot-data/`。然后在该目录执行以下命令，加载镜像并强制重新创建容器，使新配置生效。

```sh
docker load -i circlebot.tar.gz
docker load -i circlebot-dsh.tar.gz
docker compose up -d --force-recreate --remove-orphans --wait
```

<details>
<summary>从源码在本地构建镜像并部署</summary>

在仓库根目录运行以下命令。

```sh
docker compose up -d --build --force-recreate --remove-orphans --wait
```

</details>

`--remove-orphans` 会清理同一 Compose 项目中旧服务名对应的容器。主服务和 DSH 的数据保存在 `./circle-bot-data/`，首次启动时会自动生成并保存内部令牌。部署只发布 `3000` 端口，登录管理台后点击右上角的 DSH 即可通过 `/dsh/` 访问。

### 首次使用

1. 打开 `服务器IP:3000`，使用初始密码 `admin` 登录并设置新密码。
2. 在「状态 → 添加机器人」选择「QQ 扫码连接」，用手机 QQ 扫码并确认授权后，管理台会自动验证并保存。也可以手动填写 AppID 和 AppSecret，点击「验证并保存」。
3. 在「AI 配置 → 模型」添加模型并测试连接。
4. 在「会话配置」中选择回复模型、触发条件和可用工具，保留 QQ 发送能力，启用群聊或私聊配置。
5. 发送符合触发条件的消息，在「对话记录」中查看回复和模型上下文。

### 注意事项

- QQ 官方默认限制机器人的群聊权限。请群主在群内为机器人勾选「允许接收全部消息」和「允许主动发送消息」，否则机器人接收群消息和主动发送消息的能力会受限。
- 机器人收到某个群聊或私聊的第一条消息后，管理台才能为该会话单独配置规则。在此之前，只能配置适用于全体群聊或私聊的默认规则。

## 本地开发

使用 PowerShell 7 和 Node.js `^24.22.3` 或 `>=26.13.1`。参照 [.env.example](.env.example) 创建 `.env`，在仓库根目录运行以下命令。

```powershell
npm ci --prefix main-circle-bot
npm ci --prefix dsh-circle-bot
./start.ps1
```

运行 `./stop.ps1` 停止服务。测试与构建命令见 [开发约定](AGENTS.md)。
