# Issue #194：Windows 关机 / 注销退出回归验收

## 根因与修复

tao 0.35.3 在收到 `WM_ENDSESSION`（确认结束会话）之后派发 `LoopDestroyed`，却没有终止事件循环，后续消息触发 `cannot move state from Destroyed`。本次使用上游修复 [tao #1157](https://github.com/tauri-apps/tao/pull/1157)：锁定 Tauri 2.12.7 / runtime-wry 2.12.5 / tao 0.37.3 / wry 0.57.4。

tao 0.37.3 的 [会话结束分支](https://github.com/tauri-apps/tao/blob/cc987583ab3adec3e0691ea4c06bc13d908d78cf/src/platform_impl/windows/event_loop.rs#L2344-L2359) 仍先同步派发 `LoopDestroyed`，然后才退出进程。Tauri 映射为 `RunEvent::Exit`，执行应用收尾并在回调返回后清理托盘和资源表。普通退出、重启与会话结束沿用原来的四个收尾动作，不增加独立 Win32 退出处理或强退兜底。开启应用日志时，末尾新增不合并的 `[window] shutdown_complete` 记录；日志等待最多 500 ms，记录剪贴板位置是否实际保存、插件宿主是否完成关停，不记录内容或路径。

## 安全复测

先构建，再运行（不真的注销，也不结束当前正在运行的正式版）：

```powershell
pnpm tauri build --no-bundle
# 关日志，检查原始 stderr 和进程退出码
powershell -NoProfile -File scripts/verify-session-end.ps1
# 开日志；这 15 秒内可打开独立剪贴板窗口，让脚本验证收尾及保存结果
powershell -NoProfile -File scripts/verify-session-end.ps1 -EnableAppLog -PreparationSeconds 15
```

可用 `-ExecutablePath` 指定待测构建；用 `-ExpectPanic` 在修复前的旧构建上复现。脚本为每轮创建随机独立应用标识与 WebView2 数据目录，校验诊断报告的 PID 和两类数据目录后，才向该 PID 的 `Tauri Window` 及隐藏的 `Tao Thread Event Target` 投递 `WM_QUERYENDSESSION` / `WM_ENDSESSION`。真正处理会话结束的是后者；仅向可见窗口投递无法在本机触发。首次使用默认会开启应用日志，所以关日志的验收会先预热此隔离 profile、再按关日志配置启动新进程，以保证 stderr 没有被日志管道接管。

每次的 `verification.json`、stderr 和（如开启）应用日志保存在 Git 忽略的 `src-tauri/target/session-end-verification/<运行标识>/`。日志开启的检查要求进程正常退出、无 panic、一次退出完成记录及宿主关停；如果打开了剪贴板窗口，还会复制保存的 `clipboard-window.json` 供核对。

## 2026-12-08 本机实际验证

环境：Windows 11 23H2（22631）、WebView2 147.0.3912.72、2560×1600 / 150% DPI 单显示器。保留 `release-features.json`，未退出正式版。原始与升级后的 exe 分别由 `pnpm tauri build --no-bundle` 构建。

| 构建 / 测试 | 结果 | 运行标识 |
| --- | --- | --- |
| main `bf643d0c`、关日志 | 退出码 101；复现 tao runner.rs:371:25 的 `cannot move state from Destroyed`；预热开日志轮也记录 `reason=panic` | `b65bf1b98ba749e0808715b163503648` |
| 升级版、关日志 | 退出码 0；stderr 无 panic | `01d5e1d120c143f290feb49cf507bd7c` |
| 升级版、开日志，主岛/设置/独立剪贴板窗口均打开 | 退出码 0；无 `reason=panic`；恰好一次收尾；剪贴板位置实际保存 | `8c9f8292cff74a2988f9d30fe81259c8` |

第三轮退出前剪贴板窗口的物理位置为 (965, 320)，大小 630×960（逻辑 420×640）；其位置文件原本不存在。退出后文件为：

```json
{"x":965,"y":320,"width":420.0,"height":640.0}
```

收尾诊断：

```text
2026-12-08 20:42:05.930 [window] shutdown_complete bounds=saved plugin_host=stopped
```

另用同一升级版的隔离实例，执行设置配置恢复的重启命令（仅使用无效测试侧 pending 文件以避免实际覆盖本机启动项及 Agent hook），PID 23200 正常退出，PID 36228 重新启动。随后打开独立剪贴板窗口，通过该实例真实托盘弹出菜单中的「退出」原生命令退出。两次退出码均为 0，无 panic；Shell_NotifyIconGetRect 确认各自退出前的托盘图标注册存在、退出后不存在。该隔离 profile 的两条收尾记录分别为：

```text
2026-12-08 20:44:05.331 [window] shutdown_complete bounds=not_open plugin_host=stopped
2026-12-08 20:45:41.379 [window] shutdown_complete bounds=saved plugin_host=stopped
```

真实鼠标悬停 / 移开验证展开与收起；右键和贴边线上的鼠标进入通过隔离实例的实际 WebView2 输入验证（避免与正在使用的桌面及其他测试实例争夺鼠标）。原生日志记录 `collapsed → expanded → collapsed`、`collapsed → tucked → peek`，实际窗口位置与形状随之更新。截图为升级版真实 exe，收起及展开图裁切自实际 WebView2 的带 alpha 渲染截图（不是浏览器 mock）；设置图为完整 Win32 窗口截图。

| 收起 | 展开 |
| --- | --- |
| ![收起态](issue-194/collapsed.png) | ![展开态](issue-194/expanded.png) |

![独立设置窗口](issue-194/settings.png)

## 全量回归

- `pnpm tauri info`：版本配套，无不匹配警告。
- `pnpm check`：831 项通过，类型检查、lint 与文件守卫均通过。
- `pnpm build`、`pnpm tauri build --no-bundle`：通过。
- `cargo test --manifest-path src-tauri/Cargo.toml`（先构建 CI 同款 example-hello fixture）：824 项通过、0 失败、34 项既有环境测试默认忽略。
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`：通过，0 告警。
- `pnpm test:regression`：178 页通过；其中 `screenshot-scaling.html?name=custom-110&dpr=1.1` 并行时失败、运行器单独重跑后通过。

本次未执行真正的 Windows 注销 / 关机、带已安装第三方插件的桌面退出、全量配置导入或多显示器混合 DPI 人工验收；建议合并前在可重启的 Windows 账户中实际注销一次（同时打开独立剪贴板窗口），再检查日志与重启后的窗口位置。
