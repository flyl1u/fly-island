# Rust / Tauri 规则（src-tauri/）

适用于 `src-tauri/` 下的所有文件，在根目录 [AGENTS.md](../AGENTS.md) 的基础上补充原生侧细则。各模块从旧位置迁到新位置的映射见 [docs/archive/architecture/migration-map.md](../docs/archive/architecture/migration-map.md)。

## 目标结构

```text
src-tauri/src/
├── main.rs                  # 只调用 fly_island_lib::run()
├── lib.rs                   # 只有 mod 声明和 run()：插件、setup、托盘、collect_commands!（汇总各模块的 tauri_commands!）
├── tray.rs                  # 托盘菜单与事件：文字跟随岛屿语言（命令 set_tray_language），显示 / 隐藏合成一项，按岛屿当前是否可见显示
├── island/                  # 主窗口：命令、窗口状态、几何计算、毛玻璃、鼠标穿透、贴边动画；gpu_adapter.rs 在启动后系统首选显卡变化时重启 WebView2 GPU 进程
│                            #   composition.rs 复用显示器检查线程，在 DWM 重启后恢复舞台透明度
├── external_storage/        # 挂载监听、文件选择、剪贴板预检和发布，local_disk/ 复用文件命令，everything/ 负责索引查询和操作确认
├── agent_approval/          # 在岛上审批（B6 第 2 期）：127.0.0.1 上的审批端点（标准库 TcpListener，挂起时能发现 Agent 断开）、按会话排队、等待上限、agent-approval.json
├── agent_status/            # AI 代理状态：快照、运行标记、Codex / Claude Code hook 安装；hooks/ 为编入二进制的 hook 脚本；sound_packs.rs 为导入的音效包（应用数据目录的 sound-packs/）
│                            #   sqlite_read.rs 只读打开 Cursor / Hermes 的库；sqlite_snapshot.rs 把持续写入的 WAL 库（Antigravity）复制到临时目录后读副本，按文件时间增量
│                            #   antigravity_quota.rs 查询本机语言服务器，antigravity_quota_windows.rs 解析真实双窗口；antigravity_quota_cache.rs 保存最后成功的额度快照，不保存凭据
│                            #   codex_activity.rs：增量保存 rollout 的 turn 边界，fixtures/ 为脱敏的真实记录
│                            #   hook_migration.rs：启动时把改名前写入 Codex / Claude Code 配置的 Hook 重写到新脚本
│                            #   reply_marker.rs：可选的回复状态标记（B9），增删 CLAUDE.md 里岛屿自己的那段说明、识别回复末行的标记
│                            #   dsh_desktop.rs / dsh_sessions.rs / dsh_credentials.rs / dsh_usage.rs：DSH 桌面端本地会话检查点、只读凭据与官方余额查询
│                            #   workbuddy_sessions.rs：WorkBuddy 桌面端本地会话记录；workbuddy_connection.rs / workbuddy_auth.rs / workbuddy_cookie_vault.rs / workbuddy_usage.rs：WorkBuddy 官网独立登录窗口、续期策略、凭据副本与积分缓存；workbuddy_profile.rs：独立登录窗口何时打开、读完即关
│                            #   zcode_credentials.rs / zcode_api_key.rs / zcode_usage.rs：Z Code 桌面凭据、Credential Manager 中的 Coding Plan API Key 与额度查询
├── app_log/                 # 问题排查日志（默认关闭）：开启后把标准错误接到管道写入 logs/，前端的报错经 append_app_log 写入；file.rs 负责一份备份的轮转
├── system/                  # 开机自启（注册表）、更新代理与配置、GitHub 下载的镜像与顺序回退（github_sources，更新、插件市场、网易云插件共用）、待办 Markdown 导出与受限同步读写（todo_sync）、已安装字体（fonts）、笔记本电池遥测、不合成 Alt 键地聚焦自己的窗口（window_focus）
├── clipboard_history/
├── config_transfer/         # 配置备份 / 迁移：原生文件对话框、受限数据与音效收集、启动恢复与撤销日志
├── file_icons.rs            # Explorer 文件图标（按类型 / 路径缓存，PNG data URL）：文件中转与剪贴板历史共用
├── file_shelf/              # 文件中转：路径列表（file-shelf.json）与命令；拖出调用 win32/ole.rs
├── media_control/           # diagnostics.rs：SMTC、进程、版本与网易云插件只读诊断；hotkeys.rs：可选音乐全局快捷键、注册状态与已有媒体会话控制
├── media_plugins/           # 网易云插件探测、固定清单下载校验、安装记录与受限提权安装 / 卸载
├── lyrics/                  # 本地 LRC、LRCLIB、QQ QRC、网易 YRC、酷狗 KRC 缓存、汽水只读 LMDB/msgpackr；online.rs 并发请求在线来源并选分数最高者，scoring.rs / artist_match.rs / search.rs 负责评分与多关键词搜索；word_formats.rs 统一逐字格式，在线结果缓存在 lyrics-cache/；LX 本机歌词按 status → 普通 lyric 就绪 → status 校验
├── mail/                    # 邮箱（命令名仍为 *_qq_mail）：附件（attachments.rs）、命令、每个邮箱一个后台服务（accounts.rs）及其崩溃后重启（supervisor.rs）、IMAP 会话、正文与内嵌图片解析、凭据
├── qq_notifications/        # QQ 通知监听；repair-qq-notification-registration.ps1 编入二进制，也可手动运行
├── telegram_notifications/  # Telegram 系统通知监听与原通知的会话激活
├── wechat_reminders/        # source.rs 统一微信进程解析、窗口选择和任务栏提醒（被示例复用）；可选的 UI Automation 摘要与 Qt 标志恢复
├── weather/                 # 时间与天气：离线中国区划、Windows/IP 定位、海外地理编码、Open-Meteo 天气
├── translation/             # 快捷翻译：窗口、全局快捷键、凭据与共享 HTTP 客户端（mod.rs）；截图批量协议（batch.rs）
├── screenshot/              # runtime.rs：可选插件门控与扩展能力；frame.rs：快捷键线程上的 GDI 冻结帧；空闲 OCR 缓存、保存、快捷键（截图期间接管 Esc）、常驻覆盖层与贴图/文字识别窗口生命周期
│                            # scroll_capture / scroll_match / scroll_samples / scroll_static：长截图采集、双向配准与固定栏处理；document_*：分块缓存、条带 OCR、PNG/JPEG 保存
│                            # recording/：录制会话、私有缓存与另存为、PCM 连续拼接、回放和片段导出；原生 API 放在 win32/recording/
├── settings_window/         # 设置窗口：按需创建与显示（mod.rs）；sizing.rs 按屏幕缩放窗口尺寸，剪贴板窗口共用
├── clipboard_window/        # 剪贴板历史独立窗口：按需创建、显示、关闭与位置记忆
├── legacy_migration/        # 改名前安装的一次性迁移（数据目录、自启、凭据、日志名、Hook 文本），在 tauri::Builder 前运行；唯一允许出现旧产品名的 Rust 模块
├── messenger_activation.rs
├── notification_diagnostics.rs
└── win32/                   # Win32 / COM 的安全封装，crate 中唯一允许 unsafe 的地方：window（窗口查询、枚举、前台切换）、
                             # screenshot_region（长截图覆盖层挖洞与还原）、scroll_input（滚轮观察与洞内右键取消）、
                             # message_window（隐藏消息窗口与安全的窗口过程）、everything_ipc（Everything 查询与回复窗口）、hotkey、clipboard、shell_hook、input、
                             # com（COM / WinRT 初始化守卫）、audio、fonts（DirectWrite 字体列表）、ole（文件拖出）、process / process_times、process_job（插件进程树退出清理）、registry、
                             # notification_state（前台是否有全屏程序）、shell_open（不弹系统错误框地打开协议）、
                             # task_switcher（让主窗口不进 Alt+Tab）、island_stage（主窗口无边框样式与 DWM 透明合成）、known_folder（下载文件夹等已知文件夹）、
                             # icon、chinese、process_env / process_tree / process_memory、file_version（exe 文件版本）、std_handle（重定向标准错误、本地时间）、uia_tabs / uia_list、caption_close、taskbar、webview_gpu（DXGI 首选显卡、结束 WebView2 GPU 进程让它重选）
```

## lib.rs 与模块组织

- `lib.rs` 只做组装：`mod` 声明、插件注册、`setup`、托盘创建、命令注册。不写业务逻辑、不定义命令。
- 命令清单不写在 `lib.rs`：每个有命令的模块在自己的 `mod.rs` 里用 `tauri_commands!` 宏列出命令（写 `crate::` 开头的完整路径，例如 `crate::mail::refresh_qq_mail`，子模块的命令也列在顶层模块里），`lib.rs` 的 `collect_commands!` 把各模块的清单串成一个 `generate_handler!`。新增命令只改所在模块的 `tauri_commands!`；新增一个有命令的模块时，才在 `collect_commands!([] ...)` 里加上模块名。`tauri_commands!` 要放在内联测试模块之前（clippy `items_after_test_module`）。
- 文件超过 800 行或承担多个职责时，改成目录模块 `foo/mod.rs` 加子文件。常见的拆法：

  | 文件 | 内容 |
  |---|---|
  | `mod.rs` | `#[tauri::command]` 薄层、`init()`、对外类型 |
  | `service.rs` / `state.rs` | 后台线程、全局状态、事件推送 |
  | 领域文件（如 `content.rs`、`geometry.rs`） | 纯逻辑，便于单测 |
  | `tests.rs` | 测试模块，超过 150 行时从源文件中移出 |

- 模块对外只暴露命令、`init()` 和前端需要的类型，其余用 `pub(crate)` 或保持私有。
- 不新建 `utils.rs`、`common.rs` 这类杂物模块。确实有通用代码时，按用途命名（例如 `win32/registry.rs`、`fs_write.rs`）。

## 命令

- 命令返回 `Result<T, String>`，错误信息要让用户能读懂，因为前端会原样显示。
- 会阻塞的命令，或调用窗口、COM、Windows UI 的命令，声明为 `async`，避免阻塞 IPC 线程（在 Windows 上可能死锁，见 `settings_window/mod.rs`）。
- 命令函数保持薄：只做参数校验，然后调用服务或领域函数。
- 命令名就是函数名，属于对外契约。纯重构中可以移动函数所在模块，但不能改函数名或参数名。
- 事件名定义为模块内的 `const`，向特定窗口发事件时使用窗口 label 常量（例如 `settings_window::WINDOW_LABEL`），不写字面量。
- 新增命令后，同步更新前端对应的 `api.ts`；用到插件权限时更新 `capabilities/default.json`。新窗口的 label 必须加入 capabilities 的 `windows` 列表。

## 错误处理

- 生产代码禁止使用 `unwrap()` 和 `expect()`。只有在能证明不会失败时才允许使用（例如字面量常量的解析），并且必须附注释说明理由。测试代码不受此限。
- `Mutex` 加锁使用 `lock().map_err(...)` 或 `unwrap_or_else(PoisonError::into_inner)`，不要因为锁中毒导致整个应用崩溃。
- `let _ = ...` 忽略错误只用于尽力而为的操作，例如推送事件、清理临时文件。
- 错误转换就近写 `map_err(|error| error.to_string())` 或带上下文的 `format!`，不吞掉原始错误信息。

## unsafe 与 Windows API

- **`unsafe` 只能写在 `win32/` 中**，对外暴露安全函数，参数尽量用 Rust 类型（`&str`、`u32`），不让调用方传裸指针。生产代码中 `win32/` 以外没有 `unsafe`；窗口过程实现 `win32::message_window::WindowMessages`，枚举窗口用 `win32::window::for_each_top_level_window` 的闭包。
- `wechat_reminders/source.rs` 及它用到的 `win32/` 文件也被 `examples/wechat_reminder_probe.rs` 通过 `#[path]` 编译，这些文件只能依赖 `windows` crate，不能引用 crate 内其他模块。
- 每个 `unsafe` 块上方必须写 `// SAFETY:` 注释，说明满足了哪些前置条件。
- 句柄、COM 对象等资源用 RAII 类型包装，在 `Drop` 中释放，不手动配对 close。
- COM 初始化与反初始化在同一线程中配对完成。
- 开机自启只使用当前用户注册表路径 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`，遵循最小权限。
- 写文件（例如 Markdown 导出）必须校验目录和文件名，禁止写入不受控的路径。
- 新增 `windows` crate feature 时只加实际需要的项，`dev-dependencies` 中同样如此。

## 状态与线程

- 全局状态（`OnceLock`、`static`）封装在所属模块内部，通过访问函数使用，不跨模块直接引用。
- 后台线程和 worker 在对应功能关闭时必须能退出或暂停；长循环要检查停止信号，不能空转轮询。
- 跨线程推送事件统一走 `AppHandle::emit` / `emit_to`，不在后台线程直接操作窗口，必要时切换到主线程执行。

## 测试

- 纯逻辑（几何计算、解析、状态机、配置合并）必须有单元测试。
- 测试模块超过 150 行时移到 `<模块>/tests.rs`，在 `mod.rs` 中通过 `#[cfg(test)] mod tests;` 引入。
- 依赖真实桌面环境（运行中的 QQ / 微信、通知权限）的测试必须标注 `#[ignore = "原因"]`，不得进入默认测试集。
- `examples/` 中的探测程序用 `cargo run --example <name>` 手动运行，用于排查兼容性问题，不放生产逻辑。

## 配置与构建

- 修改 `tauri.conf.json` 中的窗口配置时，同步检查 `capabilities/default.json`、前端 `main.tsx` 的窗口分发，以及 Rust 中的 label 常量。
- `agent_status/hooks/fly-island-agent-*.{cmd,ps1}` 和 `qq_notifications/repair-qq-notification-registration.ps1` 通过 `include_str!` 编入二进制，修改后需要完整的 Rust 验证。
- `legacy_migration/` 只存放迁移前安装的兼容读取与一次性清理；其他生产模块不得重新引入迁移前产品名。它在 `tauri::Builder` 前运行，覆盖应用数据目录、自启、凭据、Hook 配置和回复标记。
- clippy lint 在 `Cargo.toml` 的 `[lints.clippy]` 中声明（`undocumented_unsafe_blocks`、`unwrap_used`、`expect_used` 为 deny），测试代码的放行写在 `clippy.toml`；不要在源文件中用 `#![warn]` / `#[allow]` 重复声明这些 lint。`cargo clippy --all-targets` 保持 0 告警；个别确实无法消除的默认 lint（例如参数即 IPC 契约的命令触发 `too_many_arguments`）在该项上用带 `reason` 的 `#[expect(...)]`。
- 验证：`cargo test --manifest-path src-tauri/Cargo.toml` + `pnpm tauri build --no-bundle`。涉及窗口、托盘、注册表行为的改动，在风险需要时用 `pnpm tauri dev` 手动检查折叠态、展开态、贴边收起和托盘隐藏。
- 成功生成 release 可执行文件后，按根目录规则同步桌面快捷方式。

市场设备读取入口位于 device_battery，由插件宿主提供受管理的安装目录。护眼休息窗口位于 eye_care，Win32 层级控制位于 win32/eye_care.rs。

插件 API v1：`plugin_host/` 为 manifest / protocol / packages / storage / process / service 分层，插件源码在仓库 `plugins/<id>/` 独立 crate；这些 crate 不加入主程序 workspace。新增插件不能把网络、数据库或客户端依赖引入主程序。

磁盘管理的句柄相对创建与改名在 `win32/disk_transfer.rs`，发布及回滚判定在 `external_storage/publication.rs`。文件标识无法核实时禁止回退到按路径覆盖或删源。
