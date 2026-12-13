# 插件宿主架构（API 1）

两类插件的术语、字段、AI 工具卡接入、设置归属、信任和发布约束以 [插件规范 v2](../plugins/specification.md) 为准；[API 1](../plugins/api.md) 是独立包 wire 参考。本文只记录实现模块与职责，不另设第二套规范。

## 后端

| 模块（`src-tauri/src/plugin_host/`） | 职责 |
| --- | --- |
| `mod.rs` / `service.rs` | Tauri IPC、开发/正式 host、批准范围、已安装状态、进程生命周期、staging 安装事务、公共快照与动作；目录/更新/安装共用实际来源解析。 |
| `manifest.rs` / `protocol.rs` | 清单和四类完整快照校验。 |
| `index_signature.rs` / `download.rs` / `packages.rs` | 每路官方索引验签（含回退）、受限传输及大小/哈希、索引解析和安全解包；没有已验证索引缓存。 |
| `storage.rs` / `transfer.rs` | 安装态与凭据、非秘密备份恢复。位置及格式见 [data-storage.md](data-storage.md) 和 [contracts.md](contracts.md)。 |
| `process.rs` / `jobs.rs` | stdio 握手/超时/有限重启及独立进程，下载及安装/卸载任务；Win32 Job Object 的进程树释放由 `win32/process_job.rs` 封装。 |

独立包源码在 [plugins/](../../plugins/)，使用自己的 Cargo workspace、锁和 SDK；不把包 crate 加进主程序依赖。正式市场批准名单由 `plugins/market-packages.json` 与前端共用；显式开发索引失败回退官方时切回官方验签/下载策略。发版及本地预览见总规范第 6 节。

## 前端

- `features/plugins/native/catalog.ts`、`native/storage.ts`：内置原生插件注册、装/启用；独立市场目录、设置归属。前端 `features/plugins/api.ts` 为 IPC 边界，`usePlugins.ts` 合并公共快照变化，`placement.ts` 计算设置归属，`PluginSettingRow.tsx` 渲染 manifest 控件。
- `windows/settings/PluginMarket.tsx`：市场安装管理与任务进度，不渲染业务设置。AI 工具页通过 `AgentToolList`、`PackagedAgentToolCard`、`agentToolPlacement.ts` 使用宿主 v1 适配，不改包协议。
- `features/agent-status/PluginQuotaRings.tsx` / `pluginSessions.ts` 适配额度与会话，`features/messages/pluginNotifications.ts` 适配消息，继续由主岛组合与仲裁。通用插件 panel 与专用设备/护眼/下班倒计时面板按需求加载，未打开不渲染。
- 下载/校验/安装/启动等错误映射本地化提示，诊断见应用数据目录 `plugin-logs/catalog.log`、`plugin-logs/<id>.log`（脱敏）。

## 专用功能入口

| 功能 | 边界与专题 |
| --- | --- |
| 时间、天气、日历及居中时钟 | 原生插件不启动独立进程；`features/weather`、`calendar-marks`、`centered-clock` 领域及 Rust 天气 IPC。见 [时间与天气](../plugins/clock-weather.md)、[日历](../holidays.md)、[已下架的居中时钟](../plugins/centered-clock.md)。 |
| 设备电量与音频 | 宿主管理的市场包 C#/Rust 桥接（非通用 stdio），引擎保留原兼容路径；见 [实现/构建](../../plugins/device-battery/README.md)。无线电量使用通用 API 1 加受审宿主音频和展示回执，见 [专题](../plugins/wireless-battery.md)。 |
| 护眼 | 插件提供时钟/动作，`eye_care/` 及 `windows/eye-care` 按需创建休息窗口并使用主题化宿主面板。见 [护眼](../plugins/eye-care.md)。 |
| 截图、长图及录屏 | 原生 `screenshot/`、相应前端窗口和独立配置；可选 OCR 资源不随宿主打包。见 [截图插件](../plugins/screenshot.md)、[OCR 资源](../plugins/screenshot-ocr-resources.md)。 |

四项社区接入的来源及当时验证记录：[PR 审查档案](../archive/investigations/pr-review-2026-11-27.md)。
