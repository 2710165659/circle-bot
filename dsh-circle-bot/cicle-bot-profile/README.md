# dsh 档案 cicle-bot-profile（精简 Web 档案）

以 Web 界面为底的精简档案：保留 `dsh-base` + `dsh-web-app` 两层里的全部 Web 插件，
关闭内置的四种模式，只留一个精简模式 `lean`，权限固定为「完全放开」。

仓库启动脚本将档案复制到 `$DSH_HOME/profiles/cicle-bot-profile`，再按档案名启动。

## 与 web 档案的差别

| 项目 | web 档案 | lean 档案 |
|---|---|---|
| 插件层 | base + web-app + dsh-pet | base + web-app（不带宠物插件） |
| Agent 模式 | standard / ptc / minimal / cordis | 仅 lean |
| 权限档位 | 仅查看 / 工作区内修改 / 完全放开 | 只有完全放开（写死） |
| 审批提示 | 有（ask） | 无（approval 未挂载） |
| 命令执行 | bash-sandbox / pwsh-sandbox（受围栏） | bash-local / pwsh-local（不受限） |
| 文件读写 | fs-sandbox（受围栏） | fs-local（不受限） |
| 权限选择器 / 审批卡片 | 有 | 无（ui-permission、ui-approval 未挂载） |

`sandbox` 与 `sandboxPolicy` 两个宿主服务保留挂载：侧边栏终端、文件树、workflow/PTC、
`plugin_manager` 工具都要注入 `sandboxPolicy`，删掉会让这些 Web 功能整块掉线。
它们被钉死在 `danger-full-access` 档位，不围栏任何操作，也没有第二个档位可选。

## 文件

- `package.json` —— 档案清单与 bundle 顺序（`dsh.profile.bundles`）。
- `cordis.yml` —— 空入口列表，组合由 patch 层叠加而成，不要手改。
- `cordis.patch.yml` —— 本档案的全部改动（关闭四种模式、新增 lean、精简权限、模型路由）。

## 启动

在仓库根目录执行 `./start.ps1`。脚本使用 `dsh-circle-bot` 中锁定的 `@deepseek-ai/dsh@0.3.0-rc.2`，并注册 Circle API、MCP、网页、模型和 Skill 五个本地插件。管理台右上角的 DSH 入口通过本地代理打开网页。

## 模型与 Skill

DSH 会话默认加载当前工作区 `skills` 目录中的 Skill。设置的「Skill」页可查看全局目录，也可按工作区查看合并后的可用项。

模型从 Circle Bot 管理端自动同步，在 DSH 设置的「模型」页面分配默认模型与群聊 / 私聊覆盖。原模型页、登录引导、账号与意见反馈入口、Agent 预设界面已移除。

群聊与私聊工作区位于 `$DSH_HOME/chat/<kind>-<appId>-<target>`；DSH 原有 `sessions` 存储目录保留给宿主使用。管理端和插件配置见 [Circle API 说明](../dsh-plugin-circle-api/README.md)。
