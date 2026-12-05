# 无线设备电量 / Wireless Battery

通过 Fly Island 原生面板显示 BatteryHub 电量，支持刷新、分页和可配置的低电量提醒。使用 API v1，不声明最低宿主版本。宿主接入点为 SDK 异步发布支持、插件设置归类与图标登记；使用既有统一打包脚本。

作者 / Authors：[@zloghs](https://github.com/zloghs)、[flyliu](https://github.com/flyl1u)（维护者适配 / maintainer integration）。

## 用户使用

- 安装维护者发布的 ZIP：包内只有一个插件 EXE，另有清单和许可文件。用户无需 Rust、Git、MSVC 或网络。
- 引擎及对应源码/许可嵌入 EXE，首次读取释放到 `%LOCALAPPDATA%/FlyIslandWirelessBattery/bundled/<hash>/`。
- 每分钟读取一次，可手动刷新；每页最多 15 台设备，另有一行当前音频输出，仅多页显示页码。翻页使用缓存，不重新扫描。未知、断连和休眠不显示当前百分比。
- 只有档位的电量显示为「低电量 (≈25%)」等约值，不显示精确百分比进度条。提醒同样标注约值；阈值仍按上游估算百分比比较。
- 低电量提醒默认开启，阈值 20%，可设置 1–99% 或关闭。仅使用本轮已连接、未休眠、未充电的有效读数。每轮低电量提醒一次，充电或回升到阈值以上 5 个百分点才重新允许，多设备同轮低电量合并为一条消息。
- alerts.json 仅保存设备键的 SHA-256，避免重启或设置重载重播。宿主管理消息显示和免打扰。
- 偶发漏读时按设备保留最后读数与进度条，在百分比后提示「暂时读取失败 · 显示上次电量」。从最后成功读取起满两分钟移除，连续刷新不延长期限；缓存仅存内存、最多 256 台，不参与提醒或去重重置。恢复读数后清除提示。
- 每轮最多合并 8 台设备提醒，同一来源至少间隔 10 秒，其余设备留待后续读取，实际发出提醒才记录已提醒标记，避免遗漏。
- 从插件卡片「打开设置」进入「功能 → 无线设备电量」，修改语言和提醒阈值。目录声明为独立功能栏目；低电量消息仍通过宿主消息页展示。
- 停用、关闭或 stdin EOF 时主动取消读取、终止并回收读取器子进程；不会等待 180 秒的读取超时。

0.2.1 起没有插件内更新按钮。运行时不联网，不启动 PowerShell、Git 或 Cargo。引擎更新由维护者编译成新版插件并发布，用户经宿主插件安装渠道更新。旧版 active.txt/versions 不再参与引擎选择，不自动删除；始终使用当前插件内嵌引擎。读数只在本机经 stdio 传给宿主。

## 扬声器与耳机切换（0.2.4）

在「功能 → 无线设备电量」选择扬声器和耳机对应的活动输出设备，选择后由宿主自动保存。列表按真实设备名称显示，不要求输入端点 ID；重名设备仍按不同 ID 绑定。随后可在设置中的分段控件或岛上插件页点击「切换扬声器／切换耳机」。未绑定、重复绑定或已断开的目标不会启用切换。

只在用户点击时改变系统（console）和媒体（multimedia）输出，保留通讯输出和所有输入设备。成功必须读回确认；部分失败会尝试恢复原角色，无法恢复时明确提示检查 Windows 声音设置。仅枚举活动 render 端点，最多 128 个且序列化列表最多 64 KiB；音频状态每 5 秒读取一次，点击刷新或切换后立即更新，不增加硬件电量扫描频率。

使用既有 API v1 action（audio-outputs、switch-speaker、switch-headset），不新增 RPC 方法、publish 字段、权限或自绘窗口。宿主目录的 audioOutputs 声明启用原生 SettingsRow / SettingsSelect / SettingsChoice 适配；升级宿主源码才能获得该下拉绑定界面，旧插件清单不完整时仍显示原设置，不触发音频查询。两个 text 设置 speaker-output / headset-output 在 plugins-state.json 作为非秘密偏好保存，跟随原有备份与卸载行为；不新增用户文件、localStorage key 或 Tauri 命令。

Windows Core Audio / PolicyConfig 适配为本插件独立 Rust 实现，unsafe 仅位于 src/win32/；不编译或链接 device-battery 的 MyFinder/AGPL 音频桥。没有运行时网络、PowerShell 或外部音频工具。

## 维护者构建与发布

维护者需要 Windows、兼容上游的 Rust、Git 和 MSVC 构建工具。上游为 ferloom/Wireless-Device-Battery-Monitor 的官方 batteryhub-json 目标。

```powershell
# 显式更新上游、构建并打包
& .\plugins\wireless-battery\build.ps1 -UpdateUpstream
# 复用上游缓存，只构建并打包插件
& .\plugins\wireless-battery\build.ps1
# 从干净的上游 checkout 构建指定版本
& .\plugins\wireless-battery\build.ps1 -SourceDirectory D:/path/to/BatteryHub
cargo test --manifest-path plugins/Cargo.toml -p wireless-battery
cargo clippy --manifest-path plugins/Cargo.toml -p wireless-battery --all-targets -- -D warnings
```

upstream-release.json 记录发布对应的上游仓库、完整提交号和插件版本；市场打包要求活动缓存与它一致。单独 build.ps1 属于开发构建，不自动修改发布来源记录。

默认包为 artifacts/plugins/wireless-battery.zip，包含精确对应的上游及插件源码归档。统一 build-plugins.ps1 也能构建同一个单 EXE 插件。首次没有缓存时 build.rs 准备上游；普通缓存构建不会自动取得最新适配；正式发布入口会默认检查最新上游，也可先运行 pnpm release:prepare。维护者构建会执行上游构建脚本/依赖，并访问 github.com 和 Cargo 依赖服务（或配置的镜像）。Update-Upstream.ps1 仅用于维护者构建，不嵌入运行程序。

上游或插件代码变化时，先提高插件清单与 Cargo 版本、更新 plugins/Cargo.lock 并提交，再发布新 ZIP；同版本包不覆盖。通过审核并加入 plugins/market-packages.json 后，维护者可按既有流程运行 pnpm release:plugins --no-upload 验证，再运行 pnpm release:plugins 发布 ZIP 和索引。已加入市场批准列表；pnpm release 在宿主构建完成后发布市场插件，成功后才公开宿主。pnpm release --no-upload 同时验证两者而不上传。发布目标与宿主一致，为 flyl1u/fly-island。

pnpm release 与 pnpm release:plugins 默认查询上游默认分支最新提交，按精确提交构建；上游变化时自动提升插件版本并同步锁文件，写入 upstream-release.json，然后停止等待验证和提交。也可先运行 pnpm release:prepare。宿主后续打包只验证已准备的提交，避免构建途中上游移动；网络或构建失败直接中止，不回退旧包。pnpm release:plugins --prepared --no-upload 用于离线复现已记录版本。插件适配更新不要求重建宿主。

## 本地测试

启用本地插件开发开关后运行 pnpm tauri dev，通过设置中的插件开发者模式加载完整构建目录，不能加载源码目录。代码更新前先停用；清单变更后卸载旧注册再加载。本地开发开关不提交。步骤见 [快速开始](../../docs/plugins/quickstart.md)。读取器接入不代表所有型号均已实机验证。

## 规范与审核信息

- 设置归类：`src/features/plugins/native/catalog.ts` 中 `standalone`；语言为面板及通知偏好，提醒开关与阈值为通知偏好，刷新和翻页为用户动作。已加入市场批准列表。
- 图标：`src/assets/plugins/wireless-battery.svg` 是本项目原创的电池闪电应用图标，随宿主 MIT 许可；64×64 viewBox、圆角 14、蓝青渐变底及白色主体，建议强调色 `#4ea7c1`。在卡片、分组标题和侧栏复用，清单不新增图片字段。
- 运行时权限：`system-devices` 用于上游读取器访问 HID/蓝牙/USB 电量；`write-home-files` 用于释放内嵌文件与保存提醒标记；`panel`、`notifications` 分别发布面板和提醒。无账号、凭据、运行时网络请求或遥测。
- 读写路径：安装目录只读取，不保存用户数据；`%LOCALAPPDATA%/FlyIslandWirelessBattery/bundled/<hash>/` 读写内嵌读取器、上游源码、许可与元数据，`alerts.json`/`alerts.pending` 保存设备键 SHA-256 集合。旧版本目录不自动清理。设备名称和读数仅驻留内存及本机 stdio，不写入提醒文件。
- 边界：读取器每次输出最多 256 KiB、256 台设备，单次超时 180 秒，只允许一个读取任务；面板每页 15 台设备和一行音频状态，持久提醒标记最多 4096 个，文件读取上限 512 KiB。不同轮次的提醒追加保留；已展示历史各保留 5 分钟，最多 99 条且序列化合计不超过 128 KiB，超限淘汰最早记录，另留一个当前事件位置。SDK 每秒检查缓存/调度，音频每 5 秒只读刷新，内容不变不重复 publish；设备扫描仍为每分钟一次或用户刷新。
- 构建期域名：`github.com` 获取上游代码，Cargo 的 `index.crates.io`/`static.crates.io` 获取依赖（配置镜像时以维护者配置为准）；只发送公开依赖/仓库请求，不发送设备读数。
- 提交审核仍需：真实小岛演示录屏、设备实测结果、明暗主题/中英文/窄窗口/免打扰与停用验收，以及测试机器和插件进程树的空闲/刷新 CPU、常驻/峰值内存、扫描规模及耗时。自动测试不能替代这些材料。

## English

The native panel displays BatteryHub readings with refresh, pagination and configurable low-battery alerts. Users install maintainer-built packages; no Rust, Git, MSVC or network access is required. One plugin EXE embeds the reader, its corresponding source and license, extracted into the per-user bundled/<hash>/ directory. There is no runtime updater, network permission or invocation of PowerShell/Git/Cargo. Legacy update pointers no longer override the embedded reader.

Maintainers refresh upstream with build.ps1 -UpdateUpstream, validate and publish a new plugin version through the existing release:plugins channel after market approval. Cached developer builds alone do not refresh upstream. Host and standalone plugin releases now query upstream HEAD by default, build that exact commit and update the plugin version, lockfile and upstream-release.json when it changes. Preparation stops publishing until those changes are validated and committed; pnpm release:prepare can run separately. Prepared builds verify the pinned cache without querying upstream again. Fetch/build failures abort instead of falling back to an old reader. Build tools and network access are required only on the maintainer machine. Bump manifest/Cargo versions and update the lockfile before publishing changed code/readers; published ZIPs are immutable. Wireless Battery is included in the approved market selection; host releases publish market plugins to flyl1u/fly-island before the host. --no-upload validates both without uploading. Common packaging is reused; no minimum host version is declared.

Alerts default to 20%, configurable to 1–99% or off. Only current connected, awake, discharging readings trigger alerts. Hashed per-device latches prevent replay after restart; charging or recovery five points above the threshold rearms them. The host controls messages and DND. Dynamic copy uses the declared language setting; manifest labels follow the host language.

Missed devices retain their last percentage and progress bar with a warning beside the percentage. Cached entries expire two minutes after their last successful read regardless of refresh frequency. This in-memory cache holds at most 256 devices and never triggers or rearms alerts. Fresh readings clear the warning.

Coarse levels retain their label and approximate percentage; exact percentage bars are hidden for these readings. Notifications use at most eight devices per scan and defer overflow to later scans without marking it as notified. Asynchronous snapshots are published under the state lock using the SDK manual-publication loop, so a completed read cannot be overwritten by an older SDK snapshot.

Version 0.2.2 registers this device feature as a standalone settings page, with an original full-colour SVG application icon in the host (MIT). The host reuses it for the card, group title and sidebar; the manifest still uses the supported battery panel icon. Paging uses cached readings. A one-second cache/scheduling tick only publishes changed snapshots; hardware reads remain on a 60-second schedule or explicit refresh, with a single worker. Shutdown/EOF cancels and reaps the reader within the host grace period. New notification summaries are at least ten seconds apart, without latching deferred devices.

Permissions cover local device access, user-directory writes and panel/notification publication. Runtime reads/writes only the installed bundle and `%LOCALAPPDATA%/FlyIslandWirelessBattery/` (embedded reader/source/license/metadata and hashed alert latches); no credentials, telemetry or network access. Bounds are 256 KiB/256 devices per read, a 180-second read timeout, 15 battery rows plus one current-output row per page, 4096 latches and a 512 KiB latch-file read limit. Later alert batches retain earlier confirmed messages, each for five minutes. History holds up to 99 events and 128 KiB of serialized event data, evicting oldest entries first, plus one current event. Build-time network requests fetch public GitHub and Cargo sources only. Review still requires a real-island demo, real-device/visual/DND/disable acceptance and process-tree CPU/memory/scan measurements; automated checks do not replace them.

### Audio output switching (0.2.4)

The host settings page uses existing selectors to bind active speakers/headphones by endpoint ID while showing device names. Bindings are declared non-secret settings in plugins-state.json and use the existing backup/uninstall flow. Only explicit clicks change console/media output; communications output and capture defaults are preserved. Switching requires readback; partial failures attempt rollback and distinguish a failed restore. Disconnected/unbound/duplicate targets are disabled. Audio reads every five seconds, independently of the battery reader. The plugin uses existing v1 actions and system-devices permission, with no new RPC methods, contribution fields, windows or runtime dependencies on another plugin. Update the host for the catalog-declared native audio settings adapter. Windows interop is independently implemented in src/win32/ rather than copying/linking the AGPL bridge.

### Low-battery delivery receipts (0.2.5)

默认 20%、充电或回升 5 个百分点后重新允许提醒，沿用 alerts.json 持久化去重。发现低电量只排队，不把免打扰期间的事件当成已收到。新版宿主实际显示收起消息/阅读器，或展开消息卡片进入可视区后，通过既有通知 action 确认精确批次；成功写盘后才标记已提醒。磁盘失败可重试，过期批次回执不影响新事件。待展示事件不按五分钟直接丢弃，但新扫描确认失效时会撤销；已确认历史仍保留五分钟。旧文件格式和历史标记兼容，不迁移；自动展示确认需要新版宿主配合。

Discovery queues an event instead of persisting a delivered latch. The updated host acknowledges the exact event only after visible collapsed/adaptive previews or an in-view card on the expanded Messages page. Persistence must succeed before confirmation; failures retry and stale receipts cannot consume replacement events. Defaults remain 20%, charging or threshold +5 for rearming, persistent deduplication and ten-second confirmation spacing. Pending events await display while readings remain valid; confirmed history expires after five minutes. Existing latch format/history are preserved. Automatic delivery confirmation requires the updated host.

### Compatibility and notification state (0.2.6)

新版宿主通过临时 `_host-wireless-battery-receipts=true` 声明实际展示确认能力；旧宿主回退到原有的一次性通知和持久化去重，不等待回执。新宿主仍遵循默认 20%、充电或回升 5% 后重新允许、免打扰时不提前确认的规则。旧宿主保持其原有免打扰语义。音频失败提示不会被后台枚举覆盖，扫描重试显示读取状态，低电量预览支持悬停及选区保留。

Updated hosts negotiate delivery receipts through a transient initialize capability. Older hosts retain their legacy one-shot notification, persistent deduplication and DND behavior. Updated hosts retain the 20% threshold, charging/threshold +5 rearming and confirmation only after visible delivery. Background reads no longer erase audio failures, retry scans show reading status, and battery previews can be held while hovering or selecting text.
