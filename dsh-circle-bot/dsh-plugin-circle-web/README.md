# Circle Web

此插件通过 [cordis.patch.yml](cordis.patch.yml) 配置 DSH 原生网页。管理台顶栏的 DSH 按钮会打开当前实例，登录由 [Circle API](../dsh-plugin-circle-api/README.md) 和主服务代理处理。

- 「模型」展示管理端同步的供应商和模型能力。编辑入口位于 Circle Bot 的「AI 配置 → 模型」。
- 侧栏、工作区选择器、「工作区分配」和「Skill」按 `（会话备注）原工作区名称` 显示工作区。未设置备注时，私聊在工作区名称前显示最近一次有效的 `（昵称）`，群聊保留原名。网页回到前台时刷新，前台每 10 秒同步一次。
- 「工作区分配」由 [模型插件](../dsh-plugin-circle-model/README.md) 提供，用于选择各工作区的执行模型。
- 「Skill」按来源展示可用技能。

档案关闭当前版本的预览说明、账号通知、凭据引导与 Agent 预设选择。调整插件组合后，从仓库根目录重新运行 `./start.ps1`。
