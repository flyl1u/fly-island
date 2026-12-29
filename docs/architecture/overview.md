# 架构总览

本文描述 Fly Island 的运行时架构、目标代码结构、从现有文件到目标位置的迁移映射，以及对外契约清单。编码规则见 [AGENTS.md](../../AGENTS.md)、[src/AGENTS.md](../../src/AGENTS.md) 和 [src-tauri/AGENTS.md](../../src-tauri/AGENTS.md)，历史迁移步骤见 [refactor-plan.md](../archive/architecture/refactor-plan.md)，插件 API v1 架构见 [plugins.md](plugins.md)（进程树清理由 `win32/process_job.rs` 封装）。

## 运行时架构

```text
┌──────────────────────── WebView2（同一前端包，按 ?window= 分发）────────────────────────┐
│  main：悬浮岛 · translation：快捷翻译 · clipboard：独立剪贴板 · settings：独立设置     │
│  按需插件窗口：截图/长图编辑、贴图、OCR、护眼休息（录屏复用截图覆盖层）                 │
└────────────┬─────────────────────────────────────────────────────────────────────────┘
             │ invoke（命令，请求/响应）        ▲ emit / emit_to（事件，后端主动推送）
             ▼                                │
┌──────────────────────────────── Rust（Tauri 2）──────────────────────────────────────┐
│  lib.rs 组装：插件 / setup / 托盘 / generate_handler!                                  │
│  领域模块：island · agent_status · system · clipboard_history · file_shelf · media_control │
│           mail · qq_notifications · wechat_reminders · telegram_notifications · translation · settings_window │
│  后台服务：IMAP IDLE 收信、剪贴板监听、通知监听、微信提醒与摘要、鼠标穿透循环          │
└────────────┬─────────────────────────────────────────────────────────────────────────┘
             ▼
   Windows：Win32 / WinRT（SMTC 媒体、音频端点、通知监听、注册表、窗口）、凭据管理器
```

各项数据存在哪里见 [data-storage.md](data-storage.md)。

主窗口的原生样式由 `win32/island_stage.rs` 从**创建前**到运行期全程保持无边框。根本原因是 tao 0.37 的 `WindowFlags::to_window_styles()` 对 `decorations: false` 仍以 `WS_CAPTION | WS_SYSMENU | WS_CLIPSIBLINGS` 调用 `CreateWindowExW`，只在 `WM_NCCALCSIZE` 返回 0 隐藏边框；DWM 因此缓存了带 `fly-island` 标题的初始帧，在随后每次鼠标穿透切换 `WS_EX_LAYERED` / 几何收起时重新合成，表现为启动约 5 秒后顶部 44 物理像素的浅色横条（#252）。**源头修复**：`run()` 在 `tauri::Builder::default()` 之前调用 `install_creation_guard()` 安装线程级 `WH_CBT` 钩子，在 `HCBT_CREATEWND` 中仅对首个类名为 `Tauri Window`、标题为 `fly-island` 且含 `WS_CAPTION` 的 `CREATESTRUCTW` 去掉 `WS_CAPTION` / `WS_THICKFRAME` / `WS_SYSMENU` 等（`strip_caption_from_create_struct()`），写 `stage_frame event=cbt_strip_caption`；次窗口（如带标题栏的设置页）不受影响。此后 `install()` 在**主窗口所属线程**（`run_on_main_thread`）安装 `WM_STYLECHANGING` / `WM_NCPAINT` 子类，并无条件调用 `refresh_stage_surface()` 以 `SWP_FRAMECHANGED` 让 DWM 重算非客户区、配合 `RDW_ERASE` / `RDW_ERASENOW` / `InvalidateRect` / `UpdateWindow` 擦除整窗表面；子类吞掉 `WM_NCPAINT` 并在 `WM_STYLECHANGED` 后重建 DWM 帧；`island::start_stage_surface_guard()` 每 400ms 用 `caption_pixels_present()` 检测顶部两段像素并自愈兜底。`install` 与启动期的 `stage_frame` 诊断写入 `app_log`，包含 `stage_top_pixel()` 采样的顶部合成像素。`show_island_window()` 在 `window.show()` 之后再次调用 `refresh_stage_surface()` 并安排 450ms 后的几何中性帧重建。DWM 重启恢复透明合成时同样幂等执行。Windows 8 起不能依赖合成切换消息，`island/composition.rs` 在已有的显示器检查线程上观察当前桌面的 DWM 窗口进程号。发现进程更替后，在主线程恢复透明合成并重绘主窗口和子窗口。托盘隐藏期间暂停检查，重新显示后再处理。该路径独立于液态玻璃的桌面采集。

新用户默认偏好由 `features/onboarding/` 的静态快照与存储初始化负责；`windows/island/initializeDefaults.ts` 在配置恢复后、React 挂载及设置读取前用 Web Lock 协调各窗口，仅主窗口应用原生偏好。`features/appearance/index.ts` 公开 `FIRST_LAUNCH_SETTINGS`；老配置 normalize 继续使用独立的兼容默认值。任何现有应用键均阻止初始化，避免更新改动老用户配置。

外观设置选择本机字体时，`features/appearance/api.ts` 经 `system/fonts.rs` 异步调用 `win32/fonts.rs` 枚举已安装字体。字体名称随外观设置保存，主岛和设置预览复用 `features/appearance/localFont.ts` 生成的字体栈。

待办每日 Markdown 的可选反向同步由 `features/todos/todoMarkdownSync.ts` 串行协调（稳定采样、三方合并、防回环），`useTodoFileSync.ts` 负责日期/目录生命周期和低频轮询；Rust `system/todo_sync.rs` 提供受限读取及版本比较写入。默认关闭时仍走原 `todo_export.rs` 单向导出。偏好、恢复副本与数据流见 [data-storage.md](data-storage.md)，命令契约见 [contracts.md](contracts.md)。

待办图标位于 `features/todos/icons/`，设置页和收起岛共用渲染组件。自定义 SVG 校验后作为独立图片渲染，收起岛的剩余数量来自当前待办列表。

配置迁移（issue #87）由前端 `features/config-transfer/` 与原生 `config_transfer/` 负责；Win32 JSON 对话框封装在 `win32/file_dialog.rs`。原生模块在服务初始化前恢复允许的数据文件；所有 WebView 在 React 挂载前等待启动门禁，只有主窗口应用 localStorage 后确认完成。插件、剪贴板与 Agent 集成的可迁移部分由各自 `transfer.rs` 提供，凭据不跨边界；异常保留可重试的备份和文件撤销日志。格式见 [contracts.md](contracts.md)。

产品更名兼容由原生 `legacy_migration/` 与前端 `shared/storage/legacyMigration.ts` 负责。原生迁移在 `tauri::Builder` 前迁移应用数据目录、凭据、自启、Hook 配置和回复标记；前端入口同步迁移 WebView localStorage。普通业务模块只使用新名字。

根目录 `release-features.json` 是前端与 Rust 的发布功能开关单一来源：`plugins`、`mailOtp` 当前关闭；`pluginMarket` 自 3.2.8 起在正式版打开（用户要求 2026-11-19）。`pluginMarket` 控制内置市场与正式批准独立包宿主；`plugins` 控制开发模式、本地目录与索引覆盖。正式配置 `plugins:false, pluginMarket:true` 可以运行批准的市场包。关闭市场时原生安装记录保留而不读取；开发宿主与正式宿主的区别见 [插件规范 v2](../plugins/specification.md)。前端通过 `features/releaseFlags.ts` 读取，`src-tauri/build.rs` 将同一配置转为编译期 cfg，由 `release_flags.rs` 导出常量。两项插件能力均关闭时保留旧数据与 IPC 契约，独立宿主不启动进程、请求索引或修改配置；关闭邮箱验证码时邮箱同步不提取验证码或为此请求正文，复制入口也不运行。每项仅改 JSON 中对应的一个值并重新构建即可恢复。回归运行器分别启动正式配置和开启保留功能的 Vite 测试实例；测试覆盖不通过生产运行时开关实现。

Codex 的会话展示仍由 `agent_status/session_scan.rs` 读取 rollout 尾部；`codex_activity.rs` 在内存中增量保存完整文件的 turn 边界、用户提示时间和最后完成时间，避免长上下文把开始记录挤出尾部。按文件修改时间扫描所有日期目录，兼容旧目录中恢复的会话。前端 `features/agent-status/completion.ts` 统一判定显式完成时间变化，供弹出与声音使用。无新增持久化文件。实测与限制见 [Codex 会话排查记录](../archive/investigations/codex-thinking-sessions-2026-11-15.md)。

Agent 的 DSH 桌面端来源由 `agent_status/dsh_sessions.rs`（只读本地检查点、合并去重、宿主聚焦）、dsh_desktop.rs（官方与社区宿主识别、目录发现）、`dsh_credentials.rs`（受限凭据读取）和 `dsh_usage.rs`（官方余额只读查询与内存缓存）承担；从现有会话命令和聚焦命令接入，余额有独立的 `get_dsh_usage` 命令。前端仍在 `features/agent-status/`，余额展示在 `DshQuotaRing.tsx`，纯逻辑在 `dshUsage.ts`。详见 [DSH 接入说明](../deepseek-harness.md)。

WorkBuddy 桌面端会话由 `agent_status/workbuddy_sessions.rs` 只读解析（本地会话记录与打开中的会话登记，聚焦主窗口），从现有会话命令和聚焦命令接入。WorkBuddy 的 `agent_status/workbuddy_connection.rs` 管理专用 WebView2 官网登录和后台续期，`workbuddy_auth.rs` 决定续期时间与失败退避，`workbuddy_cookie_vault.rs` 保存并恢复凭据副本，`workbuddy_usage.rs` 读取积分汇总。远程登录窗口 `workbuddy-sign-in` 使用独立浏览器配置，由本地设置页启动；`workbuddy_profile.rs` 决定它何时需要：5 分钟内的有效读数直接回缓存，读完一次就关掉窗口（独立配置意味着一整套独立的 WebView2 进程，常驻约 250 MB），只有登录进行中时保留。岛屿和设置页共享原生余额缓存，额度环按 `agentQuotaSources` 选择；AI 工具卡统一宿主连接设置，MiniMax 使用新增 `agentShowMinimaxQuota` 选择，包 API 1 不变。

WorkBuddy 官方授权与账单解析在 `workbuddy_official.rs`，登录任务、缓存与凭据轮换由 `workbuddy_official_flow.rs` 协调；`workbuddy_curl.rs` 只用系统 curl 向固定账单域请求，凭据走 stdin。旧网页登录兼容，不要求迁移现有 Cookie。

Z Code 的 Coding Plan 额度由 `agent_status/zcode_usage.rs` 查询，优先读取 Windows 凭据管理器中的手动 API Key 配置（`zcode_api_key.rs`），未配置时回退到 Z Code 桌面版登录凭据；设置页只拿到 Key 是否存在与掩码。额度缓存在原生内存中，Key 或平台变更时清除。

Antigravity 的额度仍由 `agent_status/antigravity_quota.rs` 向本机语言服务器查询，`antigravity_quota_windows.rs` 解析 `RetrieveUserQuotaSummary` 的真实 5 小时／每周窗口，`antigravity_quota_cache.rs` 在岛屿自己的缓存目录保存成功快照，关闭来源应用或重启岛屿后沿用原始时间与模型窗口。前端 `QuotaRings.tsx` 负责上下弧与独立悬停区域，`AgentProviderMark.tsx` 使用 `assets/brands/marks/` 的无底板品牌标志；会话列表的 `AgentProviderIcon.tsx` 继续使用原始应用磁贴。

微信的进程解析、窗口归属和主窗口选择统一在 `wechat_reminders/source.rs`，供打开动作、提醒监听、摘要读取和探测程序复用；需比较完整路径时使用 `win32/process.rs` 的 canonicalize 与归一化回退。微信摘要开启时，微信提醒服务通过 `win32/caption_close.rs` 将微信关闭按钮的点击转为最小化，通过 `win32/taskbar.rs` 控制最小化窗口的任务栏按钮。

Telegram Desktop 使用 Windows 通知时，`telegram_notifications` 通过 WinRT 读取摘要。用户点击后，服务从当前用户的系统通知数据库只读查询该条通知的激活参数，并交给 Telegram 的原生通知回调。目标失效或激活失败时保留仍可见的卡片，并显示错误。

## 目标结构

前端和 Rust 的目标目录树，以及各目录的职责，分别见 [src/AGENTS.md](../../src/AGENTS.md#目标结构) 和 [src-tauri/AGENTS.md](../../src-tauri/AGENTS.md#目标结构)。本文记录现行模块职责；历史迁移映射已归档。

外观颜色逻辑位于 `features/appearance/`：`HexColorInput` / `hexColor.ts` 处理输入，`colorPalette.ts` 校验三色，`colorRefresh.ts` 编排一次性刷新，`colorPresets.ts` 处理预设去重与上限，`ColorPresetRow` 呈现芯片；所有备份、迁移标记和预设读写仍收口在同目录 `storage.ts`，复用 `lib/storage.ts` 的安全读写。

笔记本电池是插件市场里的内置插件（`features/plugins/native/catalog.ts` 的 `battery`），偏好、快照观察和读数规则位于 `features/battery/`。`windows/island/useIslandBattery.ts` 按安装状态读取，并提供窗口可见性和 Tauri 读取适配器；收起岛为电池位加宽（`slotWidth.ts`）。`BatteryReadout` 画收起态的电池，也用在「岛上的排列」预览里。原生命令在 `system/battery.rs`，通过 `win32/battery.rs` 读取系统电源状态和 WinRT 容量报告。在「设置 → 插件」安装，装上后侧栏多一个「电池」设置栏目（`catalog.ts` 里声明 `settings: { placement: "standalone", category: "battery" }`）。启用曲线时复用系统电源快照，以至少 30 秒的间隔记录电量与充电状态，长时间运行后降低采样密度以保留完整时间跨度。

### 前端依赖方向

```text
main.tsx → windows/ → features/ → components/、lib/、utils/、i18n/、styles/
```

## 其他文档

窗口置顶在插件市场独立安装。主窗口从 `features/window-topmost/` 同步偏好，`window_topmost.rs` 调用 `win32/window_topmost/` 管理当前窗口的置顶和可选边框。快捷键用消息窗口接收，只有存在置顶窗口时才监听系统窗口事件。

截图插件的 `features/screenshot/` 提供标注算法、类型化 IPC、坐标换算、统一 OCR 拼接规则、原位翻译配色与排版、普通截图和长截图共用的有界批量翻译队列及 OCR 自然行模型；`windows/screenshot/` 组合覆盖层（含选区内原位译文层）并提供自适应文字行，`windows/pinned-image/` 组合桌面贴图，`windows/screenshot-ocr/` 提供对标微信的浅色提取文字结果窗口（左侧原图按比例完整显示与行悬停高亮，右侧 280px 可编辑纯文本与单项复制）。Rust 的 `screenshot/` 持有抓屏、OCR、快捷键与窗口生命周期，Windows API 仍位于 `win32/`。翻译通过 `features/translation/index.ts` 复用现有设置；Rust `translation/batch.rs` 校验批量应答的编号或标记，并使用和单条翻译共用的客户端。见 [截图插件](../plugins/screenshot.md)。

截图以 `native/screenshot` 安装状态独立门控，插件卡片打开 `ScreenshotPluginSettings`；`useIslandScreenshot` 将安装开关和快捷键偏好同步到 Rust `screenshot/runtime.rs`，关闭和卸载保留偏好。截图相关窗口前端通过动态导入按需加载；启用后预建并常驻隐藏的截图覆盖层（首次创建使用就绪握手），快捷键线程先用 GDI 冻结屏幕（`screenshot/frame.rs`）再显示覆盖层。OCR 模型空闲后释放，未安装不预建窗口。`screenshot_capabilities` 与 `screenshot_start_task` 提供长截图与录屏的能力版本、统一入口和各自的开关。使用与生命周期见 [截图插件](../plugins/screenshot.md)。

长截图由原截图覆盖层直接开始。`win32/screenshot_region.rs` 从窗口区域减去物理选区，结束后还原；覆盖层保持全屏和置顶，不为滚动切换焦点或移动鼠标。`win32/scroll_input.rs` 观察选区滚轮（不转发或注入）并处理洞内右键取消。`windows/screenshot/ScreenshotScrollOverlay.tsx` 在洞外绘制指引、预览和四按钮。`screenshot/scroll_capture.rs` 采样选区像素并通过 `scroll_match` 双向配准；`document_*` 管理分块、导出和条带 OCR。完成直接复制到剪贴板，编辑或保存才打开 `screenshot-document`，复用按视口绘制的长图编辑器。`features/screenshot/scroll/` 收口长图 IPC、分块绘制和条带导出；翻译沿用既有配置、凭据和队列。

录屏沿用截图选区。录制时，同一窗口退出全屏，物理尺寸收缩为控件面板并从系统捕获中排除，以便播放器继续渲染。`screenshot/recording/` 管理会话、暂停、私有磁盘缓存和另存为，`win32/recording/` 负责 Windows Graphics Capture、D3D11 裁切缩放、Media Foundation 编码及 WASAPI 声音采集。采样包按 PCM 帧数连续拼接，设备时钟用于音画与双输入对齐。完整视频直接提交缓存文件，剪切优先复用原编码流。

- [data-storage.md](data-storage.md)：每项数据存在哪里、由哪个模块负责
- [contracts.md](contracts.md)：对外契约清单（localStorage key、事件、命令与文件格式）
- [migration-map.md](../archive/architecture/migration-map.md)：历史结构重构时旧文件到新位置的对照

## 媒体诊断与本地校准

应用诊断由 `app_log` 的有界单写入线程收口；前端 `features/diagnostics/api.ts` 仅传白名单字段，Win32 探测保持在安全封装内。覆盖面、隐私和 ZIP 结构见 [诊断日志](../investigations/diagnostic-log.md)。

`media_control/hotkeys.rs` 独立持有音乐全局快捷键的消息窗口，复用剪贴板组合键解析、`win32/hotkey` 注册与媒体 worker；前端 `features/media/useMusicShortcuts.ts` 在主窗口媒体 hook 中同步 localStorage，设置页只编辑与读取状态。快捷键冲突由设置窗口组合各领域配置，审批键始终预留。

歌词源位于 `lyrics/`：QQ 专属接口与 QRC 解密（`qqmusic.rs` / `qrc_cipher.rs`）、酷狗原生缓存（`kugou_cache.rs`）、汽水只读 LMDB 快照和 msgpackr 解码（`soda_cache.rs` / `soda_lmdb.rs` / `soda_msgpack.rs`）、网易 YRC 与共享逐字格式转换（`word_formats.rs`），统一输出增强 LRC。来源顺序、兼容缓存与限制见 [歌词源说明](../lyrics-sources.md)。

`media_control/diagnostics.rs` 只读枚举 SMTC 会话及已知播放器进程，复用 `timeline.rs` 的可信时间戳判断和 `win32/process*.rs` 的安全进程查询，文件版本读取封装在 `win32/file_version.rs`。前端 `useMediaDiagnostics.ts` 按打开面板、切换播放器与媒体事件触发五秒节流刷新，独立于媒体轮询；`MediaDiagnosticsCard` 和 `MediaCompatibilitySection` 分别显示面板提示及设置行。无时间线的歌词点击通过 `useMediaState.calibrate` 校准 `trackClock`，不改变播放器状态与 `positionAnchor`。
- `src-tauri/src/media_plugins/`：网易云精准进度插件的只读探测、固定版本下载校验、显式安装 / 卸载与安装记录；受限提权调用封装在 `win32/media_plugin_elevation.rs`，注册表探测封装在 `win32/media_plugin_registry.rs`。

## 时间与天气及排列预览（2026-11-19）

插件设置放在哪一页由插件目录（`features/plugins/native/catalog.ts` 的 `settings`）声明，`features/plugins/placement.ts` 算出已启用插件的栏目与分组（已安装停用的 AI 工具仍留卡），设置面板、侧栏和插件卡片只读这份结果。内置插件 `clockWeather` 通过 `features/plugins/native` 的安装态启用，并声明独立的时间与天气设置页。`features/weather/` 收口城市与缓存存储、IPC、自动定位调度、WMO 纯映射及时间/天气叶子组件。`src-tauri/src/weather/` 封装中国大陆离线区划查找、Windows 和 IP 定位、海外反查与 Open-Meteo 请求。主窗口 `useCollapsedTodo` 低频预留状态位宽度，自动长度时 `useCollapsedChrome` 测量收起栏里文字以外的部分（状态位、留白、间距），`collapsedTextMeasure` 用画布按收起栏字体量文字，宽度本身由纯函数 `collapsedWidth.ts` 计算。时间的分钟状态留在叶子中，不驱动窗口重渲染。数据与契约见对应文档。

内置 `centeredClock` 插件由 `features/centered-clock/` 提供本地格式化、设置和折叠态叶子；`useCollapsedTodo` 负责展示优先级与尺寸估算，`IslandCollapsedBar` 负责居中组合。分钟/秒更新仅留在时钟叶子，不驱动主窗口重渲染。

排列编辑器和 `IslandPreview` 共享 `features/appearance/islandPreviewStyle.ts` 的外观变量。通用排序 hook 的 FLIP/指针跟随为可选参数，仅编辑器启用；页面入口与其它调用者保持原有交互。
### 护眼休息窗口（插件 0.2.0）

`plugins/eye-care` 只负责单调时钟、空闲/全屏查询与休息动作；`plugin_host/service` 将已启用插件的有界快照转交 `src-tauri/src/eye_care`。该模块按需创建 `eye-care-rest-*`，页面入口 `?window=eye-care`，组合位于 `src/windows/eye-care`，UI 位于 `src/features/eye-care`。旧 GDI 按钮、遮罩及进程发现不再使用。`win32/eye_care.rs` 只约束这些窗口自身的层级；现有窗口标识与置顶设置保持兼容。


市场插件日历标记由 features/todos/calendar-marks 提供。设备电量的界面和绑定在 features/device-battery，原生读取在 src-tauri/src/device_battery，仅执行宿主管理的市场包。MiniMax Code 的只读会话与额度、可选审批接入位于 plugins/minimax。

倒计时显示：`components/countdown/Countdown.tsx` 与护眼休息面板复用 `lib/useCountdown.ts`，剩余秒数、下一刷新边界与格式化由 `utils/countdown.ts` 计算。按绝对截止时间刷新，隐藏时停止定时，恢复可见时校准；不新增后台 IPC 或持久化。

无线设备电量的音频枚举/切换位于 plugins/wireless-battery/src/audio.rs（事务与回滚）和 src/win32/audio.rs（COM 安全封装），不把原生依赖加入宿主。features/plugins/PluginAudioOutputSettings 与 usePluginAudioOutputs 通过既有 action 读取并校验快照，windows/settings 依据目录 settings.audioOutputs 组合控件，仍使用既有插件偏好存储。岛内页面由 features/device-battery/WirelessBatteryDashboard 适配既有 panel 行，复用 DeviceDashboard.css 的双列卡片与音频区；经 features/plugins/index.ts 公开入口读取快照和动作。IslandPages 按启用状态按需加载，expandedHeight 使用与 device-battery 相同的 420px 高度上限，不修改通用 PluginPanel 或 API v1。

无线设备电量 0.2.5 把发现与展示确认分开：plugins/wireless-battery/src/alerts.rs 管理待展示批次、事件令牌和持久化已确认集合，离线/恢复读数撤销待提醒事件；alerts/tests.rs 覆盖状态机与写入失败。宿主 features/messages/pluginNoticeReceipt.ts 识别通知动作约定，useDeferredBatteryNotice.ts 在既有消息仲裁后等待空位；usePluginNoticeReceipt.ts 检查窗口可见性和真实 DOM 可见帧后回传既有 action。收起消息、自动展开阅读器和可视消息卡片分别在 CollapsedMessageContent、MessageNoticeReader、PluginNotificationCard 确认；MessagesPanel 的 isOpen 防止收起时保留的 DOM 消耗提醒。不新增 Rust 宿主依赖、Tauri 命令或 API v1 字段。

无线设备电量的回执能力由 plugin_host/storage.rs 的 runtime_settings 注入，旧宿主未注入时插件使用兼容通知路径。usePluginAudioOutputs 将操作错误与后台读回分离，进行中的动作不被发布触发的枚举取消；useIslandNotices 通过同一个 useHeldPreview 机制分别保留普通消息和低电量消息，并优先显示普通消息。设备退出、通知撤销或不可展示状态会释放低电量保留项。
