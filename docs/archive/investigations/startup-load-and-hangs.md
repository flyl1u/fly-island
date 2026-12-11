# 开机自启卡顿、展开后点不动、播放音乐高 CPU：排查与修复（v3.2.6）

> **历史档案**：保留当时的方案、测量、任务和未验收记录；不作为当前操作手册。现行入口见 [档案索引](../README.md)。

日期：2026-11-17。对应反馈：开机自启后卡顿 / 个别蓝屏、#73、#75、#76（第 6 条的 4、5）、#80，以及「贴边一次后悬停不再展开」「展开后很多地方点不动、移到边缘就收起」。

本文只记录**能从代码确认**的根因和这次的改动；没能复现、只能推测的单独列出。

## 后续排查（2026-12-04）：开机自启又不生效

现象：之前一直正常的开机自启，登录后小岛不再启动。

### 查到的情况

- `HKCU\...\Run` 下的 `Fly Island` 值在 12 月 2 日到 3 日之间被删掉了，用户没有在设置里关过自启。
- 同一时段安装目录被整体重写过，说明这段时间用下载的安装包手动装过新版本。
- Tauri 的 NSIS 模板遇到已安装的旧版本时，重装页默认选「先卸载再安装」，而这个卸载**不带 `/UPDATE`**（只有应用内更新走 `tauri-plugin-updater` 时才带）。卸载里我们自己的 `NSIS_HOOK_PREUNINSTALL` 和模板都会在非更新卸载时删除 Run 值，新版本装好后没有任何地方重新登记，程序启动时的 `try_repair_registration` 也只修正已有的值、不会补回缺失的值。应用内更新不受影响。
- 排查时注意：Claude 等工具派生的进程看到的 `HKCU\...\Run` 是一份虚拟化视图（读写都只在这份视图里，与登录时 Explorer 读到的不同），之前「写进去能读回、开机却不执行」也是这个原因。核对真实值要从进程树外读取，例如用 `Win32_Process.Create` 起一个进程把结果写到文件。

### 修复

- `NSIS_HOOK_PREUNINSTALL`：非更新卸载删除 Run 值前，若 `Fly Island` 或旧名称的值存在，就在 `HKCU\Software\flyisland\fly-island` 写 `RestoreLaunchAtStartup = "1"`。勾选「删除应用数据」时模板随后会删掉整个键，标记一起消失，彻底卸载不会留下自启。
- `NSIS_HOOK_POSTINSTALL`：读到标记且 Run 值不存在时，按 `"<安装目录>\fly-island.exe" --autostart` 重新登记，然后删除标记。值已存在时不覆盖。Windows「启动应用」的启用状态不在 Run 键里、卸载时也不删，所以用户在系统里禁用过的仍保持禁用。
- 用隔离的测试键编译、运行钩子，覆盖了：先卸载再安装（恢复为新目录）、`/UPDATE` 卸载（不动、不写标记）、自启关闭（什么都不写）、只有旧名称的值（登记新名称）、标记在但值已存在（保留原值、清标记）。

### 已知限制

- 修复写在新版本的卸载程序里。从 3.6.4 及更早版本手动「先卸载再安装」升级时，运行的是旧卸载程序，这一次仍会丢自启，需要在设置里重新打开；之后的升级不再丢。用应用内更新，或重装页选择不卸载，都不会丢。

## 后续排查（2026-12-01）：开机自启后整个会话发卡，重开就好

以前几轮都在减轻登录那一刻的负载（推迟更新检查、`hold_after_autostart` 错峰），症状却是整个进程生命周期都卡、手动重开立刻流畅，说明问题出在启动那一刻定下来、之后不会恢复的状态。这次在反馈用户的电脑上真实重启，对比了自启实例和随后手动打开的同一个 exe。

### 机器

华硕笔记本，AMD Radeon 610M 核显 + RTX 4060 Laptop 独显，另有向日葵、GameViewer 两个虚拟显示适配器；2560×1600 @ 165 Hz，缩放 150%。WebView2 147.0.3912.72。

### 测量方法

- 每个进程：优先级类、I/O 与内存优先级、能效节流（EcoQoS）状态、是否在作业对象里；GPU 进程加载的显卡用户态驱动（`nvwgf2umx` 为 NVIDIA，`aticfx64` / `amdxx64` 为 AMD）。
- 用户环境变量 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` 临时加调试端口（其余参数与 wry 传的一致），经 DevTools 协议读 `SystemInfo.getInfo` 的 GPU 设备列表和 `glRenderer`；在主窗口页面里跑仿展开负载（`backdrop-filter: blur(20px)`、阴影、圆角、`filter` 和宽高 560 ms 过渡，每 700 ms 开合一次），记录 2.8 秒内的 rAF 间隔。屏幕 165 Hz，一帧约 6.1 ms。

### 结果

| | 开机自启（Run 值，`--autostart`） | 退出后经 Explorer 手动打开同一个 exe |
|---|---|---|
| 进程优先级 / I/O / 内存优先级 / EcoQoS | Normal / 2 / 5 / 无 | 相同 |
| 主窗口 WebView2 GPU 进程的显卡 | AMD Radeon 610M（`glRenderer=ANGLE (AMD, AMD Radeon(TM) 610M …)`，设备列表第一位是 AMD） | RTX 4060（设备列表第一位是 NVIDIA） |
| GPU 合成 | 开启（不是软件回退） | 开启 |
| 仿展开负载，热身后每 2.8 秒超过 12 ms 的帧 | 36、37、38 | 0、0、0 |
| p95 / 最大帧间隔 | 12.2 ms（掉到半帧率）/ 97–151 ms | 6.2 ms / 6.2–7.7 ms |

- 优先级、EcoQoS、作业对象两种启动方式完全一致，本次开机由 Explorer 拉起的其他自启程序也都是 Normal，排除「启动项被限流」。
- 不是软件合成：两边 `gpu_compositing=enabled`，只是用了不同的显卡。
- 同一个自启进程里，稍后才创建的第二个 WebView2 环境（WorkBuddy 登录窗口）的 GPU 进程已经在 NVIDIA 上；登录后新开的进程用 DXGI 枚举，第一个适配器也是 NVIDIA。也就是说，登录早期 DXGI 把点亮屏幕的核显排在第一位，过一会儿才换成独显。
- Chromium 的 GPU 进程只在启动时按 DXGI 顺序选一次显卡，之后不会重选，所以自启的岛屿一直用 610M 合成带模糊和阴影的展开动画，整个会话掉帧；手动重开时 GPU 进程重新选到了 NVIDIA。
- 手动结束主窗口的 WebView2 GPU 进程后，浏览器进程几秒内另起一个，新进程落在 NVIDIA 上，页面保留，仿展开负载回到 0 掉帧，与重开岛屿等效。

### 修复

`island/gpu_adapter.rs`：启动时记下 DXGI 排第一的适配器（`win32/webview_gpu.rs` 的 `preferred_adapter`，按 LUID 比较），之后 10 分钟内每 5 秒检查一次；排第一的适配器变了，就经 `ICoreWebView2Environment8::GetProcessInfos` 找到主窗口 WebView2 环境的 GPU 进程并结束它，由浏览器进程按当前顺序重新选择。翻译、设置、剪贴板窗口与主窗口共用这个环境，一起恢复。每个进程最多重启 2 次，避免触发 Chromium 多次 GPU 失败后的软件回退。手动启动时只要首选显卡不变就什么都不做。

### 尚未验证

- 修复后没有在真实登录中验证：「结束 GPU 进程后重新选到独显」是手动结束进程验证的，`GetProcessInfos` 找 GPU 进程的代码路径和登录后切换发生的时间（是否在 10 分钟内、本进程新建的 DXGI 工厂能否看到新顺序）没有实测。不生效时只写一条日志，表现与修复前相同。
- 只覆盖启动后 10 分钟内的切换。睡眠唤醒、运行中切换显卡直连模式等之后的变化不处理。
- 排查时，从 Claude 会话进程树写入 HKCU Run 的值读回正常，登录时却不生效（疑似安全软件的启动项防护），切换自启目标要由用户自己操作。

不采用的做法：给 WebView2 加 `--force-high-performance-gpu` 会让所有混合显卡用户的独显常驻，增加耗电；只按启动方式推迟创建窗口则依赖不确定的切换时机。

## 后续排查（2026-11-30）

- 主窗口创建后，原生 `setup` 曾同步加载剪贴板历史、自定义目录和旧缩略图。现在由后台线程加载，剪贴板命令只在后台等待结果，窗口事件循环可以继续处理显示和输入。
- 旧的 Run 值只要已有 `--autostart`，即便程序已经移动，也会一直保留失效路径。现在手动打开时修复旧参数和已移除的目标，沿用有效的其他安装与 Windows 启用状态。已有实例时，登录启动请求直接退出，避免把当前窗口抢到前台。

## 后续排查（2026-11-21）

- **重复登录启动**。本机 Run 同时注册了带 `--autostart` 的正式版和一份仍存在的旧工作树可执行文件，两者可能在 Windows 登录时同时启动。旧迁移还会用旧命令覆盖正式版命令。新迁移优先保留已配置的 `Fly Island` 命令和启用状态，清理重复入口。只有旧入口时，按当前可执行文件和 `--autostart` 重新注册。
- **登录后卡顿**。三秒缓存过期时，调整岛屿或首次显示仍会在窗口线程上同步调用 `SHAppBarMessage`。现在只有顶部预留了工作区时，才请求后台线程刷新系统任务栏位置。窗口线程读最近一次快照继续运行，任务栏位置变化后重新定位。底部或侧边任务栏无需查询 Explorer。
- **QQ 音乐运行时占用**。默认音频端点属于系统输出，QQ 音乐通过自己的 SMTC 会话提供曲目和播放状态。原缓存每五秒重新激活音量和电平接口，采样失败也可能反复重建。现在每五秒只核对默认设备 ID，接口在设备变化或失效时才重建。音频服务暂不可用时延后重试。常规状态轮询复用媒体工作线程上的 SMTC 管理器。
- 本机默认设备保持不变时，两种刷新路径各测三批，每批 120 次。每次查找并激活两个接口的批次平均耗时中位数为 8.8 ms，查找并校验设备 ID 为 6.4 ms。测量值为墙钟耗时，覆盖单次端点刷新。
- 本机隔离实例以 `--autostart` 启动后正常显示，并响应了六次原生窗口探测。探测前后的自启注册表快照一致。真实 Windows 登录阶段的掉帧与 QQ 音乐进程的 CPU 占用仍需现场采样。

## 1. 开机自启卡顿 / 蓝屏

### 现状

- Run 值 `Fly Island` 只写 `"<exe>"`，无法区分开机启动和手动启动，所有初始化在登录那一刻同时跑。
- 首次显示 `show_ready_island → show_island → focus_window → force_foreground`：登录时对正在启动的前台程序做 `AttachThreadInput` + `SetForegroundWindow`。
- QQ 通知监听、微信提醒监听（读微信窗口、UIA、按需写微信进程内存）、网易云插件自动安装（启动 15 秒后，可能下载、可能弹 UAC）都在启动后立刻或很快开始。
- 每次岛屿改尺寸（`set_island_interaction` 是同步命令，跑在主线程）都调 `SHAppBarMessage` 查任务栏，它要等 Explorer 回应；登录 / 唤醒时 Explorer 正忙，主线程跟着卡。
- 微信标题栏按钮的 `WH_MOUSE_LL` 钩子：每次左键按下都在钩子回调里做 `GetWindowThreadProcessId`、`IsWindowVisible`、`SetThreadDpiAwarenessContext`、`GetWindowRect`、`WindowFromPoint`（会向目标窗口发 `WM_NCHITTEST`）。低级钩子回调期间整个系统的鼠标输入都在等它，超过 `LowLevelHooksTimeout` 还会被系统静默摘掉。

### 改动

| 项 | 改动 | 位置 |
|---|---|---|
| 区分开机启动 | Run 值改写为 `"<exe>" --autostart`（值名不变，见 contracts.md）。旧值启动一分钟后在后台改写一次 | `system/startup.rs` |
| 首次显示不抢焦点 | 开机启动时 `show_ready_island` 只显示、不 `focus_window` | `island/mod.rs` |
| 错峰 | `hold_after_autostart(delay)`：开机启动时，后台线程等到进程启动后 `delay` 再开始；QQ 监听 30 秒、微信监听 45 秒、网易云插件自动安装 120 秒。手动启动不受影响 | `system/startup.rs`、`qq_notifications/listener.rs`、`wechat_reminders/mod.rs`、`media_plugins/auto.rs` |
| 任务栏查询 | `top_taskbar_candidates` 缓存 3 秒 | `win32/taskbar_edge.rs` |
| 低级鼠标钩子 | 先用纯算术判断点是否在上次采样的按钮矩形内，绝大多数点击不做任何系统调用就放行；只有落在按钮上才走原来的完整校验 | `win32/caption_close.rs` |

微信相关只加延后，不改任何唤起 / 读取路径（遵守「第三方应用交互只加兜底不替换」）。

### 未改、待观察

- **蓝屏**：用户态程序本身不能直接蓝屏，更可能是登录时的负载叠加触发了驱动问题（显卡驱动对透明置顶窗口 + DWM、或安全软件对 `WriteProcessMemory` / 低级钩子的拦截）。这次减少的是开机时的并发负载和钩子耗时，没有直接证据。需要用户提供 minidump（`C:\Windows\Minidump`）里的出错模块。
- 前端 `useAgentStatus` 200 ms、`useAgentSessions` 1 秒的扫描属于 Agent 区域（另一个 session 负责），这次没动。
- 更新检查仍在前端启动后立即进行；如果开机卡顿仍有报告，可以让前端在开机启动时延后首轮检查（需要一个读启动方式的命令）。

## 2. #75 播放音乐时 CPU 25–39%、线程暴涨、暂停后不回落

### 根因（已确认）

1. `media_control/session.rs::on_media_thread` 每次读取都 `thread::spawn` 一个新线程并进入新的 COM MTA；`audio.rs::read_system_audio_peak` 每次 `CoCreateInstance(MMDeviceEnumerator)` 再为 3 个角色各 `Activate` 一个峰值表。播放时前端 500 ms 读一次电平、1.5 秒读一次状态，issue 里实测约 37 个线程/秒的创建退出，CPU 大头在这些短命线程上。
2. 前端 `useMediaState` 的快速电平轮询条件是 `playing || audioActive`。没有媒体会话时，后端把「系统输出峰值超过 0.000015」当成在播放，这个阈值几乎等于底噪：任何程序发声（游戏、浏览器、提示音）都会让 `audioActive` 一直为真，快速轮询永不停止，这就是「暂停后不回落」。

### 改动

- 新增 `media_control/worker.rs`：一个常驻的 `media-com` 线程（MTA）按顺序执行所有媒体 / 音频读取，30 秒没有任务自动退出；一个任务卡住超过 5 秒时放弃该线程、另起一个（最多同时放弃 4 个，超过就直接报错而不是继续开线程）。
- `audio.rs`：在工作线程上缓存枚举器和默认输出设备的音量 / 峰值表，每 5 秒或读取失败时重新取默认设备（跟随切换耳机 / HDMI），只用 Multimedia 角色；`read_master_volume` / `set_master_volume` 也走缓存。线程退出前先释放 COM 对象再退出公寓。
- 前端：快速电平轮询只在「有媒体会话且正在播放」时运行；无会话时只靠 1.5 秒的状态轮询读峰值。

## 3. #73 游戏模式下鼠标到顶沿，岛屿恢复并把游戏切走

### 根因（已确认，几处叠加）

1. 原生 `island/passthrough.rs` 的光标循环只看形状：贴边露边条被命中就取消穿透、发 `island-hover-changed`、`raise_topmost`，完全不看游戏模式。
2. 前端 `IslandShell` 的 `onMouseEnter`（贴边时）→ `useTuckedHoverOpen` 无条件 `peekIsland()`，`quiet` 只挡住了「展开面板」那一半。
3. `system/fullscreen.rs::read()` 用前台窗口判断全屏；岛屿一旦成为前台（被点到或拿到焦点），判断就变成「没有全屏」→ `quiet` 解除 → 悬停展开和 `take_island_hover_focus`（`AttachThreadInput` + `SetForegroundWindow`）重新允许，游戏被最小化。

### 改动

- 新命令 `set_island_game_quiet`：前端把 `quiet` 告诉原生侧。`quiet` 且贴边时，`cursor_is_inside_island` 直接返回 false（整条露边不可命中、点击穿透到游戏）；`quiet` 时不 `raise_topmost`；`take_island_hover_focus` 在 `quiet` 时什么都不做（兜住在途请求）。
- `fullscreen.rs`：前台窗口属于本进程时保持上一次的判断，不再因为岛屿自己在前台就结束游戏模式。
- 前端 `useTuckedHoverOpen` 新增 `blocked`，`quiet` 时贴边岛屿的 mouseenter 不再 peek。
- `useGameMode` 在 `!isTucked` 时清 `tuckedByGameRef` 是有意的设计（手动拉出来就不再自动收回）；误触发的来源已经堵住，这里保持不变。
- 主窗口没有加 `WS_EX_NOACTIVATE`：岛屿里有输入框（待办、笔记、翻译），全局加会让它们无法输入。贴边时已完全不可命中，未贴边的岛屿被用户主动点击时激活属于预期。

## 4. 贴边隐藏一次后悬停不再自动展开（需点一次）

### 根因（已确认）

`useIslandHover` 把 `isTucked || isPeeking` 传给 `useHoverExpand`。`isPeeking = isPeekTuck && !isTucked`，而 `isPeekTuck` 由「最小化到顶部」和「闲置贴边 + 自动收回」（`autoTuckRetract` 默认开）设置，默认 `tuckedHoverAction: "reveal"` 下只有点击打开页面才会清掉。于是第一次贴边后，岛屿永远处在 peek 状态，`useHoverExpand` 一直把它当贴边处理，悬停永不展开，直到点一次。

### 改动

只传 `isTucked`。从贴边滑出的那一刻光标在岛上，`useHoverExpand` 原有的 `armedRef` 逻辑会先解除武装，所以滑出本身不会展开；光标离开再回来（或停留在已滑出的岛上重新进入）就和没贴过边一样按悬停展开。

## 5. 展开后很多地方点不动、移到边缘就自动收起

### 根因（按确认程度）

1. **已确认**：`useHoverFocus` 在光标离开原生形状时**立即**（0 ms）`release_island_hover_focus`，把焦点还给原来的窗口；`useIslandWindow` 监听到失焦就立刻 `onCollapse()`。结果光标只要擦过形状边缘一下，岛屿就立刻收起，完全绕过「展开后自动收起」的延迟。
2. **已确认**：原生侧展开高度上限 656（`DEFAULT 306 + RANGE 350`），而 Agent 页 5 个会话 + 120% 字号 + 多行额度时前端高度超过 656。原生命中区比可见面板短，底部几行点击穿透，光标移到那里还被当成「离开岛屿」，叠加第 1 条立刻收起。
3. **已缓解**：`set_island_interaction` 跑在主线程，内部 `SHAppBarMessage` 等 Explorer；主线程卡住时 `set_ignore_cursor_events` 排在后面，窗口停在穿透态，表现为点不动。任务栏查询已缓存（见第 1 节）。
4. **未确认**：多显示器不同缩放时命中区换算（`窗口物理宽 / 820`）。窗口跨屏时 tao 会按 DPI 调整窗口物理宽度，换算仍成立；没有找到能出错的路径，未改。原生 `top_attached` 与前端 `isDetached` 的判定也没找到不一致的路径。

### 改动

- 离开展开面板后，焦点在 `max(展开后自动收起延迟, 300 ms)` 之后才归还；期间光标回来就取消。收起时仍立即归还。
- 原生展开高度上限提到 800。

## 6. #76-4 岛不在焦点时按剪贴板快捷键，松手后岛又收起

### 根因（已确认）

快捷键 → `focus_island_for_shortcut` 记下前一个窗口并把焦点给岛 → 岛展开、光标不在岛上 → `hoverFocusAction` 判为 release → `release_island_hover_focus` 在修饰键按着时返回 false 并每 120 ms 重试，**修饰键一松开**就把焦点还回去 → 失焦收起。所以必须一直按着直到动画结束（之后光标位置 / 状态变化让它不再触发）。

### 改动

`hoverFocusAction` 新增 `entered`：展开以来光标从没进过面板（快捷键打开）时不归还焦点，交给原来的收起逻辑（点外面、Esc、再按快捷键）。光标进过面板后行为和以前一样。

## 7. #76-5 刚唤醒系统，用快捷键打开剪贴板点击复制时卡死、系统变慢、随后闪退

没能复现。能确认的风险：`copy_clipboard_history_item`、`toggle_clipboard_history_favorite`、`set_clipboard_history_item_note`、`delete_clipboard_history_item`、`clear_clipboard_history` 都是同步命令，Tauri 2 里同步命令跑在主线程。复制时要 `OpenClipboard`（被别的进程占着时重试并 `sleep`）、图片要整张解码再写 DIB、其余要写历史文件。刚唤醒时剪贴板链（剪贴板监视程序、远程桌面、输入法）和磁盘都可能很慢，主线程卡住后所有岛屿窗口失去响应，置顶透明窗口不响应时 DWM 会做幽灵窗口处理，与「整个系统很卡」的描述相符；之后的闪退可能是 WebView2 判定渲染进程无响应。

**改动**：上述五个命令改为 `async` + `spawn_blocking`，在后台线程执行；命令名、参数、返回值不变。

仍需用户反馈：如果再次出现，请提供 `%LOCALAPPDATA%\com.flyisland.app` 下 WebView2 的崩溃转储和 Windows 事件查看器「应用程序」里的错误。

## 8. #80 卸载勾选删除应用数据后 AI hook 残留

`src-tauri/nsis/installer-hooks.nsh` 新增 `NSIS_HOOK_PREUNINSTALL`：仅在 `$DeleteAppDataCheckboxState = 1` 且 `$UpdateMode <> 1`（不是更新时的卸载）时，在删除可执行文件之前 `ExecWait "<exe>" --remove-agent-hooks`。变量名按当前 `@tauri-apps/cli` 2.11.4 的 NSIS 模板核对过。

`--remove-agent-hooks` 在 `run()` 最前面处理（单实例插件之前），复用 `remove_managed_codex_hook_block`、`remove_managed_claude_code_hooks` 和回复标记的关闭逻辑，只删 Fly Island 写入的内容；读不了或解析不了的配置文件不碰（`agent_status/uninstall.rs`，有单元测试）。
