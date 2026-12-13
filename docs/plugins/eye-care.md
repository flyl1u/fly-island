# 护眼提醒 / Eye Care

<img src="../assets/eye-care/logo.svg" alt="Eye Care Logo" width="80" height="80" />

作者 / Authors：[zlohs (@zloghs)](https://github.com/zloghs)、[flyliu](https://github.com/flyl1u)。市场及设置使用宿主应用图标 `src/assets/plugins/eye-care.svg`；随原 PR 提交的图形来源、许可见 [Logo 说明](../assets/eye-care/README.md)。原作者单屏演示与实测见 [#92](https://github.com/flyl1u/fly-island/pull/92)。

**0.4.0 已发布，最低宿主 Fly Island 3.4.5，协议 API 1。** 在「设置 → 插件」安装并启用；配置位于「功能 → 护眼提醒」，岛内护眼页提供状态和本轮操作。0.2.0 起休息窗口由宿主绘制；0.3.0 纳入岛内操作/清单说明，最低 3.4.0；当前以 [清单](../../plugins/eye-care/fly-island-plugin.json) 及 [最低版本](../../plugins/eye-care/min-app-version.txt) 为准。

## 使用

- 用眼时长 1–720 分钟（默认 20）、休息时长 1–60（默认 1）、空闲时长 1–120（默认 5），整数分钟，输入暂停 500ms 或失焦/回车/离开页时自动保存有效值；旧秒数和小数分钟迁移向上取整。无效输入不覆盖旧设置。
- 连续无键鼠操作到达空闲时长，暂停并重置用眼计时，恢复操作后重新开始。默认开启「全屏模式下暂停并重置计时」，全屏同样重置/冻结用眼周期；关闭后全屏不影响计时。休息计时不受两者影响。
- 岛内用眼时可重置时长、立即休息；重置恢复一次推迟机会，已推迟后再手动休息不恢复机会。倒计时、进度条及状态随当前阶段变化，空闲/全屏暂停保留数字与进度条、冻结不走。

### 两种提醒方式

| 模式 | 到点 / 现在休息 | 用户操作 |
| --- | --- | --- |
| 锁屏（默认） | 岛内显示休息状态，每个显示器一个按需创建的宿主休息窗口；并非 Windows 身份验证锁屏。 | 本轮未使用推迟时可选 5/10/15/20/25/30 分钟之一；开启允许跳过时才显示跳过按钮。跑满设定时长后窗口仍保留并显示「休息完成」，累计时间继续走，直到用户再次输入才结束并开启新用眼周期。 |
| 通知 | 不覆盖屏幕；自动展开岛内护眼页，显示「休息时间到」及冻结的累计用眼时长，点岛外不收起。 | 「推迟休息」开始下一轮并累计；「休息完成」累计归零。两种操作均清掉 attention 后收起。等待时达到空闲时长也视为完成；全屏暂停不改变等待的累计值。 |

通知模式用 `showWhen` 隐藏不适用的休息时长和允许跳过设置（保存值仍保留）。语言可选简中/英文，不改变宿主全局语言。

## 视觉、兼容及资源

- 岛内状态为「用眼中」「空闲中」「休息中」「休息完成」或「休息时间到」。用眼阶段剩余用眼时长倒计时，休息阶段已休息时长正计时，通知到点显示冻结的累计用眼时长。26px 等宽数字与 4px 进度条同秒变化；到点恰好空、休息跑满填满。用眼阶段的「现在休息」是右侧主操作；休息阶段推迟/跳过只放在宿主休息窗口，不重复在岛内。专用面板位于 `src/features/eye-care/EyeCareIslandPanel.tsx`，通用插件页不受影响。
- 锁屏窗口遵循物理显示器位置与 DPI，热插拔重新创建并保留原时间。深浅色、字体/材质跟随宿主，整屏遮挡内容、卡片使用玻璃样式，不额外捕获桌面；窄屏按钮换行、短屏可滚动。休息画面单卡：14px 标题、52–88px 黄色等宽计时、标签及 4px 进度条，分隔后推迟/跳过；完成后仅显示提示，输入恢复时关闭。可见置顶宿主窗口优先，不强制显示贴边/托盘隐藏窗口。Alt+F4 不结束本轮，系统安全快捷键仍可用。
- 只有启用且真正需要休息窗口时才创建 WebView；结束休息、停用/卸载、进程失败/重启、宿主退出或宿主判断状态失效时关闭。先状态、首帧就绪再显示；部分创建失败清理并提示、就绪 8 秒超时、每轮最多 3 次且至少间隔 5 秒。休息期间按秒检查显示器并合并 UI tick，非休息不运行窗口监视线程。CPU/常驻/峰值必须实测。
- 宿主对受支持的清单临时注入 `_host-eye-care-windows`，不写成用户偏好；旧不支持宿主显示升级说明，不开始无法呈现的休息；旧插件保留原实现，避免重复窗口。面板 `countdownTo` / `countUpFrom` / `durationMs` / `totalMs` 由宿主本地计时，动作由 `islandActions` 分出岛内实际按钮、`actions` 仍含窗口所需按钮。通知模式只有 attention 无截止时间，不创建覆盖窗口。具体 API 见 [Panel 与专用适配](api.md)。

## 接入点、数据与验收

- [plugins/eye-care](../../plugins/eye-care/)：单调时钟、空闲/全屏只读状态及动作；无联网、遥测、无关文件读取，不记录键鼠内容。
- [plugin_host/service.rs](../../src-tauri/src/plugin_host/service.rs)：受审清单与宿主能力；`src-tauri/src/eye_care/` 管理多屏生命周期；`win32/eye_care.rs` 只约束自身 Z-order。
- `src/main.tsx` → `windows/eye-care` → `features/eye-care`：首帧握手、订阅与主题化面板。窗口 `eye-care-rest-*`、`?window=eye-care`；命令 `get_eye_care_break` / `show_eye_care_break_window`、事件 `eye-care-break-changed`。窗口 capability 不授予 opener/updater。
- 非秘密偏好由宿主 `plugins-state.json` 存储，计时与会话只在内存；用户设置仍可更新/恢复，无需第二套运行数据格式。

开发者按[快速开始](quickstart.md)做可信本地预览，提交遵守 [插件规范 v2](specification.md)。真实桌面须验多屏/混合 DPI、热插拔、两模式、空闲/全屏、推迟/跳过、折叠/贴边、托盘隐藏、退出和进程组资源；浏览器 mock 不代替上述验收。

## English

Eye Care is a published API 1 downloadable plugin (0.4.0, minimum Fly Island 3.4.5). Install in **Settings → Plugins** and configure its standalone Features page. Screen time defaults to 20 minutes, rest to 1 and idle to 5; valid integer edits auto-save. Idle and, optionally, full-screen use reset and freeze the working interval.

Lock screen mode (default) shows themed host break windows on each monitor. The break can be postponed once; skipping is optional. When the rest finishes, elapsed time continues and the overlay stays until actual keyboard/mouse input; it is not a Windows authentication lock screen. Notify mode instead opens and holds the island on the break reminder with accumulated screen time. Postponing keeps accumulation, completing resets it, and long idle also completes the reminder. Irrelevant settings are hidden without losing stored values.

The host owns the panels, timers, display/DPI layout, rendering, capability check and cleanup; no plugin-provided HTML/CSS, networking, telemetry, input recording or extra screen capture. Verify multi-monitor/DPI, both modes, disabling/uninstalling, exit and real resource use. See [API 1](api.md), [specification v2](specification.md) and [quickstart](quickstart.md).
