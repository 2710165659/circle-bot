# dsh 档案 cicle-bot-profile（精简 Web 档案）

以 Web 界面为底的精简档案：保留 `dsh-base` + `dsh-web-app` 两层里的全部 Web 插件，
关闭内置的四种模式，只留一个精简模式 `lean`，权限固定为「完全放开」。

本目录原本是运行中那份档案的本地副本，现已重命名为 `cicle-bot-profile` 并复制到 `$DSH_HOME/profiles/cicle-bot-profile`。
DSH 的启动器只认 `$DSH_HOME/profiles/<名字>` 下的档案目录，并且 `--profile` 只接受名字、
不接受路径，所以要让这份副本真正跑起来，需要把目录放到 `$DSH_HOME/profiles/cicle-bot-profile`。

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

档案名是 `cicle-bot-profile`，用 DSH 启动器按名字启动即可：

```powershell
dsh --profile cicle-bot-profile --port 47999
```

注意要用 Desktop 安装自带的那份 `dsh`（应用目录下 `resources/runtime/cli/bin` 里的），
PATH 里的 npm 版是旧版本，会用旧模板初始化档案。

## Circle Bot API 与 MCP

档案包含 `@local/dsh-plugin-circle-api`、`@local/dsh-plugin-mcp-server`、`@local/dsh-plugin-circle-web` 和 `@local/dsh-plugin-circle-model`。从仓库根目录使用 `start.ps1` 安装本地插件并启动；启动前设置 `CIRCLE_DSH_API_TOKEN`。所有 HTTP 与 WebSocket 接口要求 Bearer 请求头。

模型从 Circle Bot 管理端自动同步，在 DSH 设置的「模型」页面分配默认模型与群聊 / 私聊覆盖。原模型页、登录引导、账号与意见反馈入口、Agent 预设界面已移除。

群聊与私聊工作区位于 `$DSH_HOME/chat/<kind>-<appId>-<target>`；DSH 原有 `sessions` 存储目录保留给宿主使用。管理端和插件配置见 [Circle API 说明](../dsh-plugin-circle-api/README.md)。
