# MiniMax Code

作者 / Authors [YTC0408](https://github.com/YTC0408)、[flyliu](https://github.com/flyl1u) · [Fly Island #110](https://github.com/flyl1u/fly-island/pull/110)

MiniMax Code 是已批准的独立下载插件，0.1.0 已发布（最低 Fly Island 3.3.0，API 1）。在「设置 → 插件」安装并启用后，Agent 页显示最近会话与可用额度。现行宿主在「AI 工具 → MiniMax Code」集中提供下列设置，不要求重新发布插件包：

- 卡头开关控制插件启停；连接区选择 Token Plan 地区（默认跟随 CLI、中国、国际）、可选密钥和刷新间隔。默认读取本机 MiniMax CLI 登录以查询额度；显式密钥由宿主管理，不回显。额度查询只发往 MiniMax 官方 HTTPS 域名，会话库只读，进度仅取近期会话记录。
- 额度区的显示开关只控制 MiniMax 额度环；原有会话及提醒不受其影响，老配置默认显示额度。余额/百分比是真实可读余量，未知不计为 0。
- 在连接区选择「把审批提醒接入 MiniMax Code」才注册提醒；提醒区选择审批提醒语言。标记按会话清理，等待 30 分钟后过期。可在连接区解除接入，卸载也清理自身钩子。**审批动作仍在 MiniMax Code 内执行**，不提供岛上 Claude/Codex 式审批。

Install the approved API 1 package in **Settings → Plugins** (0.1.0, minimum host 3.3.0). In **AI Tools → MiniMax Code**, Connection contains region, optional Token Plan key, refresh interval and opt-in approval hooks; Reminders contains the alert language. The display-only quota switch does not affect sessions or notifications, and the card header toggles the plugin runtime. Quota queries use only official HTTPS endpoints. Approvals remain in MiniMax Code; disconnecting or uninstalling cleans the registered hooks.
