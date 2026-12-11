# 开发与专项验收脚本

常规入口见 [AGENTS.md](../AGENTS.md#常用命令)；正式应用/插件发布见 [updater.md](../docs/updater.md)，本页登记不接入常规命令的手动检查。不要把专项浏览器 mock 或历史样本当真机验收。

| 手动专项工具 | 运行方式（仓库根目录） | 用途 |
| --- | --- | --- |
| [check-screenshot-scaling.mjs](check-screenshot-scaling.mjs) | `node scripts/check-screenshot-scaling.mjs` | 独立截图缩放检查；启动回归 Vite 与无头 Chrome/Edge，在同一个截图回归页中连续切换分辨率、DPR、自定义缩放及负坐标，按 `screenshot-scaling-cases.mjs` 中的场景并重复部分旧场景，验证坐标/物理像素在不重载 WebView 时仍正确。每场景输出 PASS 及检查数，失败非零退出。常规 `pnpm test:regression` 同样覆盖各缩放场景；本脚本额外检查连续场景，不接入常规命令、不删除。真实多屏 DPI 还需桌面验收。 |
| [measure-island-motion.mjs](measure-island-motion.mjs) | `node scripts/measure-island-motion.mjs [次数] [--scale=1.1] [--trace] [--profile] [--frames]` | 浏览器内展开/收起/翻页性能测量，记录机器、缩放、前后基线；见 [岛屿设计](../docs/design/island.md)。 |
| [verify-first-run-notifications.ps1](verify-first-run-notifications.ps1) | 按 [首次接收验收档案](../docs/archive/investigations/notification-first-run-verification.md) 在隔离应用数据与实际 Windows 客户端中运行 | 首次通知接收复测，需要明确隔离用户数据；不默认作为 CI。 |
| [verify-session-end.ps1](verify-session-end.ps1) | 按 [#194 的安全复测](../docs/investigations/issue-194-shutdown-panic.md) | 独立实例会话结束回归，不真的注销当前 Windows 用户；需要相应构建。 |
