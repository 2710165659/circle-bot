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
4. 在「对话记录 → 模型上下文」核对实际请求。`qq_send` 的 `type` 选 `text`、`image` 或 `file`。文本填 `text`，图片和文件填 `source`。普通模型文本仅供内部使用。

## 图片搜索

在「AI 配置 → MCP → DeepSeek 接口工具」设置密钥，在「会话配置 → 可用工具」勾选 `deepseek_search`。需要模型看图时，再勾选 `deepseek_view_image`，并在模型设置中开启「支持图片输入」。省略 `type` 时搜索网页。

- 以文搜图用 `{"type":"text_to_image","query":"雪山日出"}`。
- 以图搜图用 `{"type":"image_to_image","image":{"url":"https://example.org/photo.jpg"}}`。可加 `query` 辅助检索，或用 `image.region` 指定 0 到 1 的相对坐标。下例只搜索 QQ 消息第一张图片的左半部分，`ref` 替换为实际消息引用。

```json
{
  "type": "image_to_image",
  "image": {
    "ref": "m_12345678-1234-1234-1234-123456789012",
    "index": 1,
    "region": { "x_max": 0.5 }
  }
}
```

每次选一种图片来源。QQ 消息引用可直接写在 `image` 下，也可放在 `image.source` 对象里，需要 `qq_view_image` 权限。`index` 从 1 开始，设 `quoted: true` 可读取引用消息中的图片。取第一张图时也可写成 `"image":{"source":"m_…"}`。工作区相对路径写在 `image.source`，需要 `workspace` 的 `Read image` 权限。后端将所选图片上传给配置的 DeepSeek 服务。还可用 `image.url` 指定 HTTP(S) 地址，或在 `image.base64` 传入解码后最多 32 MiB 的纯 Base64。

文搜图和图搜图会优先读取缩略图，在本地为每张图片计算 64 位感知哈希 `image.phash`。哈希相同或仅有少数比特不同的结果很可能是同一张图。搜索保留所有结果，供模型挑选。缩略图不可用时尝试原图，读取或计算失败时省略该字段。

搜索结果的 `url` 指向来源网页。有 DeepSeek 图片服务（`search-image.deepseeksvc.com`）临时链接时，结果还会带当前会话专用的 `image.ref`。将下面的 `r_…` 替换成这条引用。链接有效期为 7 天，过期后重新搜索。

- `deepseek_view_image({"ref":"r_…"})` 将缩略图传给模型，缩略图不可用时尝试原图。加 `"size":"original"` 可直接看原图。每次查看一张，支持 5 MiB 以内的 JPEG、PNG、GIF 和 WebP。在「对话记录 → 模型上下文」可预览模型收到的图片。
- `qq_send({"type":"image","source":"r_…"})` 需要 `qq_send` 的图片权限。发送时优先使用 DeepSeek 的原图临时链接，只有缩略图链接时发送缩略图。

## 图片生成

在「AI 配置 → MCP → 扩展功能 → 生图设置」填写 OpenAI 兼容服务的 Base URL、API Key 和模型，可选默认尺寸与质量。测试使用当前表单实际请求一张图片，仅在弹窗预览。保存后在「会话配置 → 可用工具」勾选 `image_generate` 和 `qq_send` 的图片权限。

每次调用生成一张图。只传 `prompt` 即可文生图。`path` 可填文件名或相对路径，省略时在当前会话工作区根目录自动命名。用返回的实际路径调用 `qq_send({"type":"image","source":"art/sunset.webp"})` 即可发送。

```json
{
  "prompt": "水彩风格的山间日落，远处有一艘小船",
  "path": "art/sunset.webp",
  "size": "1536x1024",
  "quality": "high",
  "output_format": "webp",
  "output_compression": 85
}
```

传入 `images` 时自动切换到 `/images/edits`，按顺序使用 1 至 16 张参考图。下例使用当前 QQ 消息所引用的第一张图和工作区的风格参考图，`ref` 需替换为实际消息引用。

```json
{
  "prompt": "保留第一张图的构图，改用第二张图的水彩风格",
  "images": [
    { "ref": "m_12345678-1234-1234-1234-123456789012", "quoted": true, "index": 1 },
    "art/style.png"
  ]
}
```

- QQ 消息图片需要 `qq_view_image` 权限。省略 `quoted` 读取消息本身，`index` 从 1 开始，默认为 1。工作区图片需要 `workspace` 的 `Read image` 权限。后端会将选中的图片上传给配置的生图服务。
- QQ 图片和工作区文件使用 multipart 上传。引用公开 HTTPS 图片时整组改用 JSON，由生图服务读取外链，其他图片随请求以数据 URL 提交。第三方服务需支持对应的编辑请求格式。
- 本地上传支持 PNG、JPEG 和 WebP，QQ 图片每张最多 5 MB，工作区图片每张最多 16 MB，上传总量含蒙版最多 32 MB。可用 `mask` 指定与第一张图等尺寸的 PNG 蒙版，透明区域为编辑范围。蒙版来源与参考图相同。

`size`、`quality` 仅覆盖本次请求，省略时沿用设置页默认值，默认值为空时由服务决定。模型还可按服务支持情况指定 `background`、`output_format`、`output_compression` 和 `style`。透明背景搭配 PNG 或 WebP，压缩率为 0 至 100 的整数，仅用于 JPEG 或 WebP。

生图服务按默认方式返回图片。后端下载 URL 指向的图片或解码 Base64，将文件保存到当前会话工作区。模型只收到相对路径、文件大小、媒体类型和时间。

生成和下载遇到 HTTP 502、503、504 时各最多重试两次，共用 180 秒。上游返回 503 且提示 `No available compatible accounts` 时，两次重试至少分别等待 10 秒和 20 秒。生成重试复用同一个 `Idempotency-Key`，去重取决于服务端支持。下载重试只请求原图片地址。持续失败时可在对话记录中查看失败阶段、各次 HTTP 状态和最后一次请求 ID。

## 后台工具任务

普通工具启动时已有事件排队，或执行期间收到新事件，工具会转入后台。模型上下文中，工具调用后紧跟一条包含 `running` 和 `taskId` 的工具回执。下一次请求按顺序携带该回执和连续排队的用户消息。

在「会话配置 → 可用工具 → 扩展功能」勾选 `workspace_task`。模型可用 `workspace_task({})` 查看本会话仍在运行的后台工具，或用 `workspace_task({"taskId":"调用回执中的 ID"})` 查询单项。查询本身立即返回。

任务结束后，模型会收到带相同 `taskId` 的系统事件，`completed` 表示成功，`error` 表示失败。生图成功时事件包含工作区路径，失败时包含错误原因。当前会话在内存中保留最近 20 个已结束任务的查询信息，查不到时返回 `not_found`。DSH 子会话由 `dsh_status` 查询，定时任务由 `task({"action":"list"})` 查询。

## 数据与调度

`CIRCLE_DATA_DIR` 下的 `config` 保存配置，`db/messages.sqlite` 保存消息、上下文、记忆和任务。

同一来源按到达顺序调度。空闲时立即处理首条消息。每轮将队首连续的用户消息按原顺序作为多条独立输入，一次提交给模型，以最后一条消息关联 QQ 回复和执行轨迹。命令、后台完成事件和定时唤醒分别执行，前后的用户消息分批提交。

- `/stop` 停止当前工作并保留上下文。`/new` 清空模型上下文。长期记忆独立存储。
- [记忆工具](server/mcps/memory/tools.ts) `memory` 通过 `action` 选择 `list/add/update/delete`。[定时任务工具](server/mcps/tasks/tools.ts) `task` 通过 `create/list/update/delete` 管理模型唤醒。`qq_schedule` 到点直接投递预先指定的内容，支持 `create/list/update/cancel`。
- `workspace` 通过 `action` 选择 `list/read/read_image/write`。各工具只开放会话已授权的操作。自定义提示词或 Skill 若指定了旧工具名，需同步改成新调用方式。
- 两类计划都支持 `repeat`，可选 `once`、`hourly`、`daily`、`weekly`、`monthly`。创建时默认仅一次，更新时省略该字段会沿用现有规则。将 `repeat` 改为 `once` 可在下次触发后结束计划。

## 验证

在仓库根目录运行 `npm test --prefix main-circle-bot` 和 `npm run build --prefix main-circle-bot`。联调时单独指定数据目录、DSH 主目录和端口，设 `CIRCLE_QQ_EVENTS=off` 并接入本地模拟模型。

[管理台](ui/README.md) · [QQ SDK](server/qqbot-sdk/README.md) · [DSH 档案](../dsh-circle-bot/cicle-bot-profile/README.md)
