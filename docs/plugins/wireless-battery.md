# 无线设备电量 / Wireless Battery

详见 [源码及维护者构建发布说明](../../plugins/wireless-battery/README.md)。独立 API v1 插件，宿主提供设置归类、图标、设备仪表盘及 SDK 异步发布支持，使用既有统一打包脚本和市场批准流程。

作者 / Authors：[@zloghs](https://github.com/zloghs)、[flyliu](https://github.com/flyl1u)。

- 单个插件 EXE 内嵌 BatteryHub 官方读取器、精确源码和许可，运行时释放到用户目录 bundled/<hash>/。
- 每分钟读取，支持刷新和分页，单页不显示页码。未知、断连、休眠读数不显示百分比。
- 默认 20% 低电量提醒，可设置 1–99% 或关闭；充电或回升到阈值以上 5 个百分点后重新允许。alerts.json 保存哈希标记避免重播。
- 0.2.1 起无插件内更新按钮、无运行时编译或联网。普通用户不需要任何构建工具；维护者更新上游、提高版本号、编译测试，再发布新 ZIP/索引。
- 用户目录为 %LOCALAPPDATA%/FlyIslandWirelessBattery/，仅用于释放内嵌内容和保存提醒标记。旧 active.txt/versions 不再参与读取器选择，不自动删除。
- build.rs、build.ps1、Update-Upstream.ps1 都是维护者工具。构建使用 upstream-release.json 中记录的 BatteryHub 提交。需要更新时显式运行 `pnpm release:prepare --refresh`，验证新提交后再提交版本和来源记录。
- 已加入市场批准列表，按[发布门槛](../updater.md#可下载功能插件)从最新、干净且 CI 全绿的 `main` 通过 `pnpm release:plugins` 单独发布到 flyl1u/fly-island。宿主版本沿用现有发布流程。
- 0.2.2 起按功能类插件归入侧栏独立栏目，复用原创全彩 SVG 图标；翻页不重新扫描，只发布变化；通知至少间隔 10 秒，停用主动取消并回收读取器。中英文动态文案可选。
- 真实设备、主题/语言/窄窗口/免打扰/停用场景、录屏和进程树 CPU/内存测量仍需实机验收。

## English

A single-EXE API v1 native panel with configurable low-battery alerts. Users install maintainer-built packages and require no build tools. Runtime upstream updating and network permission have been removed; legacy update pointers no longer override the embedded reader. Maintainers refresh upstream, bump versions, build/test and publish through the existing plugin channel after approval. Version 0.2.2 registers standalone settings and an original full-colour icon, adds reader cancellation on shutdown/EOF and ten-second notification throttling, and pages through cached data. Maintainers publish the approved market packages to flyl1u/fly-island with `pnpm release:plugins` on clean, up-to-date main with green CI (see [release gate](../updater.md#可下载功能插件)). The host follows its existing independent release process. Real-device, visual, DND and performance acceptance remains required.

## 0.2.4 音频切换 / Audio switching

设置中的活动输出下拉框分别绑定扬声器与耳机，使用宿主既有分段控件和岛上动作切换；读回实际输出，离线目标禁用，失败尝试回滚，通讯输出与麦克风保持原样。绑定通过清单的 speaker-output / headset-output 保存为 plugins-state.json 非秘密设置；不新增权限、窗口、网络请求或用户文件。每 5 秒只读刷新音频；电量仍每分钟读取，面板每页 15 台设备和一行音频状态。旧清单没有完整动作/设置时不启用宿主音频适配。

Host selectors bind active output endpoints using existing manifest settings; segmented controls and panel actions switch console/media output after an explicit click. Readback confirms the actual result, partial failure rolls back, and communications/capture defaults are preserved. Bindings use the existing host settings store. There are no new permissions, windows, RPC methods or runtime network requests. Audio reads every five seconds; battery polling stays at one minute. Legacy manifests do not activate the settings adapter.

## 展开页 / Expanded dashboard

展开页复用 device-battery 的宿主 CSS：双列电量卡片、落单卡片通栏、大号百分比、独立音频切换区和底部刷新／翻页／设备设置。卡片区独立滚动；未知读数不画百分比和进度条，低电量使用宿主警告色。字体、字重和缩放遵循岛屿排版 token。设置仍在原来的独立栏目，分页只切换缓存，不重新扫描。页面只读取既有 panel 行和音频动作，不给插件包加入 HTML/CSS，不变更 API v1。

The host reuses device-battery's dashboard CSS: two-column battery cards, a full-width odd card, large percentages, separate audio controls and a refresh/paging/settings footer. Cards scroll independently; unknown readings have no percentage or bar, and low battery uses the host warning color. Island typography tokens control fonts, weight and scaling. Settings keep their existing standalone category, and paging uses cached readings. The view consumes existing panel rows and audio actions without plugin-provided HTML/CSS or API v1 changes.

刷新和异步扫描的读取状态显示在刷新按钮上，扫描完成后恢复；展开页不显示 BatteryHub 或单独的读取状态行，读取失败的诊断仍保留。/ Refresh and asynchronous scanning show their reading state on the refresh button until complete. The dashboard hides BatteryHub and separate reading-status lines while retaining useful failure diagnostics.

## 0.2.5 低电量展示确认 / Low-battery delivery receipts

默认开启、阈值 20%，保持 1–99% 可调；充电或回升到阈值 +5% 后重新允许提醒。发现低电量只产生待展示批次（最多 8 台），免打扰或消息占用不会写入已提醒集合。宿主在收起消息/阅读器的可见帧，或展开消息页卡片进入可视区后，发送该事件的动态 action 回执；插件先成功写入 alerts.json，再确认。持久化失败可重试，旧事件回执不能确认新的批次。未展示事件在新读数不再有效时撤销；确认后的消息保留最多五分钟，两次实际确认至少间隔十秒。旧 alerts.json 格式和已有历史标记保留，不新增权限、RPC 或用户文件。自动确认需要新版宿主与 0.2.5 插件同时使用；旧版插件通知保持原有行为。

Enabled by default at 20%, configurable to 1–99%. Charging or recovery to threshold +5 rearms the device. Discovery only creates a pending batch of up to eight devices. DND and occupied preview slots do not mark it delivered. After visible frames or a visible card on the expanded Messages page, the host sends the event-specific action receipt; the plugin persists confirmation before accepting it. Failed writes are retryable and stale receipts cannot confirm replacement events. Invalid pending readings withdraw the event. Confirmed history lasts up to five minutes, with a ten-second gap between confirmations. Existing latch files retain their format and historical entries. Automatic receipts require both the updated host and plugin; legacy notifications retain their previous behavior.

## 0.2.6 兼容性与状态修复 / Compatibility and state fixes

宿主在 initialize 的临时 settings 中声明 `_host-wireless-battery-receipts=true`。具备能力时使用实际展示回执；旧宿主未声明时，插件回退到旧版一次性通知与持久化去重，通知 action 为 null，不会等待不存在的回执。旧宿主沿用旧版免打扰语义；“被拦住不计为已展示”的保证由新宿主的展示确认实现。该能力不写入用户偏好，不改变 API v1 或 alerts.json 格式，因此市场包仍兼容旧宿主。

音频后台枚举与切换操作错误分开：发布状态不会取消进行中的动作，切换/回滚失败提示保留到用户主动重试。失败后重新扫描会优先显示读取状态。低电量消息经过既有悬停和文字选择保留机制，离开或清除选区后释放，失效通知及时撤销。

The host advertises `_host-wireless-battery-receipts=true` in transient initialize settings. Capable hosts use visible-delivery receipts; older hosts retain legacy one-shot notifications and persistent deduplication with a null notification action. Legacy hosts keep their original DND semantics; the updated host provides deferred delivery confirmation. The flag is not saved in preferences and requires no API v1 or latch-file migration. Background audio enumeration preserves operation failures until explicit retry and does not supersede in-flight actions. Retry scans show reading state ahead of previous failures. Battery notices share the existing hover/selection hold behavior and release when reading ends or the event is withdrawn.

## 0.2.7 多设备提醒历史 / Multi-device notification history

后续设备触发提醒时，保留之前已展示的消息及原 ID、时间和确认状态，不再覆盖。每条已展示消息仍保留五分钟；历史最多 99 条、序列化合计 128 KiB，超限先淘汰最早记录，另留一个当前事件位置。失效的待展示批次可独立撤销，不删除历史或提前确认其他设备。旧宿主的一次性通知同样保留历史。历史只存于内存，既有持久化去重文件格式不变。

Later device alerts retain earlier confirmed messages with their original IDs, timestamps and receipt states. Confirmed messages still expire individually after five minutes. History is bounded to 99 events and 128 KiB of serialized event data, evicting oldest entries first and reserving one slot for the current event. Invalid pending batches can be withdrawn independently without deleting history or confirming other devices. Legacy hosts also retain prior notifications. History stays in memory; the persisted deduplication file format is unchanged.

## 0.2.8 读数缓存 / Reading cache

按设备 key 缓存本轮报告的读数和单调时钟时间。部分漏读或整轮失败时保留遗漏设备，百分比后显示「暂时读取失败 · 显示上次电量」，进度条保留；新读数恢复后清除提示。从最后成功读取起满 120 秒移除，SDK 每秒调度时清理，长时间读取中同样生效，连续刷新不延长期限。缓存最多 256 台设备，仅存于内存。提醒只接收本轮读取结果；缓存不触发提醒、不解除去重，失效待展示批次照常撤销。

沿用 API v1：panel.rows.detail 末尾附加上述中文或 `Reading temporarily failed · Showing last reading`，新版仪表盘将该后缀放在百分比后；旧宿主仍能在 detail 中显示。清单、RPC 和持久化文件格式不变。

Readings are cached by device key with a monotonic timestamp. Missing devices survive partial or complete read failures with their previous percentage and progress bar; a warning follows the percentage. Returning readings remove the warning. Entries expire 120 seconds after their last successful read, including during a long scan, independently of manual refresh frequency. The in-memory cache holds at most 256 devices. Alerts consume only the current scan, never cached readings; stale readings cannot trigger or rearm an alert, and invalid pending batches are withdrawn. The existing API v1 row detail carries a localized warning suffix, displayed beside the percentage by the updated dashboard and as detail by older hosts. RPC and persisted file formats are unchanged.
