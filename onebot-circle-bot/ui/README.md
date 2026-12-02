# Circle Bot 管理台

在 `onebot-circle-bot` 目录执行以下命令。Node.js 需要 22.15 或更新版本。

```powershell
npm ci
npm run build
.\start.ps1
```

打开 `http://127.0.0.1:3000`。启动脚本在后台运行并记录进程信息，重复执行会提示已运行。前台调试使用 `npm run serve`。

重新构建后，依次执行 `./stop.ps1` 和 `./start.ps1`，让管理台与接口一起切换到新版。

关闭后台服务使用以下命令。重复执行会提示已停止。

```powershell
.\stop.ps1
```

在状态页点击“添加机器人”，填写 AppID 和 AppSecret。后端先查询 QQ 官方 `/users/@me`，验证成功后将账号保存到 `data/config/qq-bots.json`，并接入该账号。仅支持一个机器人。点击“退出机器人”会断开连接，清除保存的账号及本次消息，重启后保持退出。退出后可添加账号。

配置目录随 `CIRCLE_DATA_DIR` 确定，默认是 `./data/config`。管理台优先加载已保存的当前机器人，首次启动也可使用同目录 `.env` 中的认证配置。AppSecret 保存在后端配置文件，网页接口仅返回账号资料。配置文件已加入 Git 忽略列表。

`CIRCLE_QQ_EVENTS` 默认为 `websocket`，也可设为 `webhook`、`both` 或 `off`。使用 Webhook 时，将 QQ 开放平台的 HTTPS 回调转发到本机 `/qq/events`，代理上仅开放该路径。

状态页展示 `/users/@me` 返回的用户名、头像及事件接入状态。群聊和私聊分别展示本次进程收到的最近 100 条消息，以连续滚动日志显示，最新消息追加到底部。日志采用时间、小头像、昵称、截断用户 ID 和消息内容的格式。用户 ID 超过 12 个字符时保留前 6 位和后 4 位，悬停显示完整 ID。SQLite 历史查询留待后续。

在「AI 接入」点击「添加」，选择供应商并填写 API 地址、API Key 和模型。支持从云端抓取模型列表，并配置高级参数。支持 OpenAI Chat Completions 兼容、Responses、DeepSeek、小米 MiMo、Claude 和 Gemini。添加完成后直接用于群聊回复，目前只能保存一个接入，替换时先删除。配置位于 `data/config/ai.json`。每个群使用独立的文本上下文，同群成员共享历史，服务重启、退出机器人或删除接入后清空。模型只接收用户消息和助手消息。完整运行说明见 [AI 接入与群聊 Agent](../../docs/ai.md)。

状态页、右上角和日志头像使用同一套页面内存缓存，刷新页面后重新获取。
