# <img src="main-circle-bot/ui/public/logo.svg" width="40" align="center" alt=""> Circle Bot

让每个 QQ 群聊和私聊都有自己的 AI 助手

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-7945C6?style=flat-square&logo=deepseek&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-087F67?style=flat-square&logo=docker&logoColor=white)

Circle Bot 是一款可自行部署的 QQ 机器人。管理员可在网页管理台为不同群聊和私聊设置回复规则、提示词与可用工具。机器人可调用 DeepSeek Harness（DSH）整理资料、编写脚本和处理文件。目前仅支持 QQ 官方机器人接入。

## 项目特点

### 独立的 DSH 运行环境

默认部署方案使用两个 Docker 容器。主服务负责 QQ 消息收发、会话调度和管理台。DSH 在独立的 Debian 容器中运行，预装 Node.js 和 Python，AI 可自行安装依赖、执行命令和修改系统配置。

每个机器人账号下的群聊和私聊各有独立的工作目录，可分别配置 DSH 模型和 Skill。新任务可创建 DSH 会话，后续任务可沿用已有会话的上下文。

> **权限取舍**
>
> 为保留完整的 Linux 操作能力，DSH 默认以容器内的 root 身份运行，执行命令和读写文件无需逐次审批。所有会话共享同一个 DSH 容器，AI 可读写工作区外的文件，包括其他会话的工作目录。对系统环境的修改也会影响其他会话。Compose 以只读方式挂载主服务的模型与 MCP 配置及消息数据库。

### 会话调度与后台任务

每个会话独立维护消息队列和模型上下文。执行图片生成等耗时任务时，若有新消息到达，机器人会将任务转入后台，继续处理新消息。后台任务完成后，结果进入同一队列，与用户消息按到达顺序依次交给模型处理。

发送文字、图片或文件时，机器人始终等待 QQ 返回发送结果。模型的中间输出与工具返回结果仅供内部处理。

### 分别配置群聊、私聊与指定会话

群聊和私聊可分别设置默认规则。如需为某个群或联系人单独设置规则，可在「会话配置」中新建配置，并在「生效会话」中选择对应的群或联系人。指定会话的配置优先于默认配置。

每套配置均可独立选择回复模型、自定义提示词、指定可用工具和 Skill。触发条件支持全部消息、仅 @、关键词和正则表达式。

![群聊和私聊分别设置模型、触发时机、提示词、可用工具、Skill 和命令](docs/screenshots/conversation-settings.png)

## 管理台功能

### 查看私聊的完整模型上下文

在「对话记录 → 私聊」中选择联系人，切换至「模型上下文」。该视图直接读取当前会话的模型上下文，按原始顺序展示系统提示词、记忆、用户输入、模型输出、工具调用及返回结果。展开单条记录可查看调用参数和原始消息，切换至「QQ 消息」可核对实际收发的内容。

下图记录了模型收到两次搜索结果后发起图片生成的过程。第 8 条消息显示图片生成任务已转入后台。

![私聊的模型上下文，按顺序展示系统消息、用户输入、工具调用和后台执行状态](docs/screenshots/private-context.png)

<details>
<summary>查看工具定义和完整 JSON</summary>

「工具定义」支持按名称或描述搜索，展开后可以查看参数结构。「完整 JSON」展示当前会话的全部模型上下文。下图截取了开头的系统提示词。

![私聊完整 JSON 视图中的系统提示词](docs/screenshots/context-json.png)

</details>

### 按需开放工具

内置 MCP 工具涵盖 QQ 消息收发、网页搜索与读取、文档识别、图片生成、工作区文件管理、长期记忆和定时任务。通过「AI 配置 → MCP」可接入外部服务。

「会话配置 → 可用工具」支持按服务批量勾选，也可按名称或描述搜索后逐项选择。群聊和私聊可分别设置默认工具列表，指定群或联系人可单独启用图片生成、文件发送或 DSH 任务等能力。

![在私聊配置中搜索工具并逐项勾选](docs/screenshots/tool-selection.png)

### 管理记忆、定时任务和 Skill

- **记忆**按会话保存偏好，开启新对话后仍然保留，可在「会话数据」中查看和删除。
- **定时任务**支持在指定时间唤醒模型执行任务，或直接发送预设的文字、图片和文件。
- **Skill** 支持上传 `SKILL.md` 或带资源的 ZIP 包。在会话配置中启用后，DSH 会从对应工作区加载。

### 查看运行状态与用量

「状态」页展示今日收发消息数、活跃群聊和私聊数，以及近七天的 Token 用量。点击柱状图可查看当日的普通输入、缓存读取、缓存写入和输出用量。

![管理台显示今日消息统计和近七天 Token 用量](docs/screenshots/overview.png)

## Docker 部署

从 [GitHub Releases](https://github.com/2710165659/circle-bot/releases) 下载同一版本的 `compose.yaml`、`circlebot.tar.gz` 和 `circlebot-dsh.tar.gz`，放在同一目录。预构建镜像适用于 Linux amd64。

```sh
docker load -i circlebot.tar.gz
docker load -i circlebot-dsh.tar.gz
docker compose up -d --wait
```

从源码部署时，在仓库根目录运行 `docker compose up -d --build --wait`。部署参数见 [compose.yaml](compose.yaml)，内部令牌在首次启动时自动生成。

### 首次使用

1. 打开 [管理台](http://127.0.0.1:3000)，用初始密码 `admin` 登录并设置新密码。
2. 在「状态 → 添加机器人」填写 QQ 官方机器人的 AppID 和 AppSecret。
3. 在「AI 配置 → 模型」添加模型并测试连接。按需配置 MCP 服务或上传 Skill。
4. 在「会话配置」中选择回复模型、触发条件和可用工具，保留 QQ 发送能力，启用群聊或私聊配置。
5. 向机器人发送符合触发条件的消息，在「对话记录」中查看处理过程。点击右上角的 DSH 可打开工作区。

启用命令后，发送 `/stop` 停止任务并保留上下文，`/new` 停止任务并开启新对话，`/compact` 将当前上下文压缩为摘要。群聊中使用命令时需要 @ 机器人。

### 数据与端口

主服务数据和 DSH 工作区保存在 `./data/`，升级时请保留该目录。管理台和 DSH 网页代理默认仅限本机访问，端口分别为 `3000` 和 `48000`，可在 [compose.yaml](compose.yaml) 中调整。

## 本地开发

使用 PowerShell 7 和 Node.js `^24.22.3` 或 `>=26.13.1`。参照 [.env.example](.env.example) 创建 `.env`，将两个 DSH 令牌设为同一随机值，在仓库根目录运行以下命令。

```powershell
npm ci --prefix main-circle-bot
npm ci --prefix dsh-circle-bot
./start.ps1
```

运行 `./stop.ps1` 停止服务。测试与构建命令见 [开发约定](AGENTS.md)。
