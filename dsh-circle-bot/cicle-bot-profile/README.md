# cicle-bot-profile

Circle Bot 的 DSH 运行档案。项目固定使用 `@deepseek-ai/dsh@0.3.0-rc.2`，由 `dsh-circle-bot` 的 npm workspaces 和统一锁文件管理。

## 组成

[package.json](package.json) 先加载 DSH 基础包和 Web 应用，再加载本地插件。

| 插件 | 职责 |
| --- | --- |
| [Circle API](../dsh-plugin-circle-api/README.md) | 校验请求，管理会话、工作区和任务结果 |
| [MCP](../dsh-plugin-mcp-server/README.md) | 向主服务提供 DSH 工具 |
| [Web](../dsh-plugin-circle-web/README.md) | 配置管理台打开的原生网页 |
| [模型](../dsh-plugin-circle-model/README.md) | 同步原生供应商配置与网页工具凭据，按工作区选择模型 |
| [Skill](../dsh-plugin-circle-skills/index.js) | 展示全局及工作区 Skill |

## 启动与修改

从仓库根目录执行 `./start.ps1`。启动脚本将档案复制到 `DSH_HOME` 下的 `profiles/cicle-bot-profile` 并安装本地插件。修改仓库里的 [cordis.patch.yml](cordis.patch.yml) 后重新启动。

默认预设 `lean` 提供文件、终端、搜索、Skill 和子 Agent 能力。终端及文件工具使用本机权限。每个 QQ 来源在 `chat/<kind>-<appId>-<target>` 下拥有独立工作区。

运行 `npm test --prefix dsh-circle-bot` 检查插件行为。
