# 文档档案

这里按原 `docs/` 内的相对结构保留历史方案、比较页、实测和任务记录。日期、旧路径（历史代码实现）、当时版本、截图、测试数据、未复现/待人工验收等都是**原时点证据**；不是当下的规范、上线承诺或性能数字。移动时只调整索引及链接，当前已经落地的结论另在权威入口维护；归档不代表完成遗留人工验收。

现行入口：[架构总览](../architecture/overview.md) · [插件规范 v2](../plugins/specification.md) · [视觉设计](../../DESIGN.md) · [Agent 使用及钩子](../agent-status-hooks.md) · [发版手册](../updater.md)。历史发布说明仍保存在原 `docs/releases/`，不移动。

## 结构与 Agent 设计

| 档案 | 内容及为什么归档 |
| --- | --- |
| [agent-island-interaction-tasks.md](architecture/agent-island-interaction-tasks.md) | 早期审批、声音、提醒任务清单和实测，现有审批/提醒落地；保留兼容证据、音效来源及当时未测项。 |
| [agent-island-interaction.md](architecture/agent-island-interaction.md) | 原分期交互方案，被已合并的审批/提醒与精简设置取代；当前行为看 [Agent 设计](../design/agent.md)。 |
| [agent-session-states.md](architecture/agent-session-states.md) | 四色状态、后台任务和未看记录的历史实施过程，当前状态判断归 [Agent 设计](../design/agent.md)，不把旧任务表当现状。 |
| [agent-session-title.md](architecture/agent-session-title.md) | 原标题设计及钩子转存流程，其中旧实现已被会话直读替代；现行标题规则归 Agent 设计。 |
| [migration-map.md](architecture/migration-map.md) | Phase 0–6 的迁移对照，保留旧路径的追溯价值；当前目录以 AGENTS 与架构总览为准。 |
| [refactor-plan.md](architecture/refactor-plan.md) | 重构分步计划、基线、提交和待人工验收记录；重构已完成，此处未勾选项不因归档判定通过。 |
| [agent.md](design/agent.md) | 旧 Agent 设计全文（多轮设置、布局/提醒策略迭代及历史统计），现行规则已重写到 [design/agent.md](../design/agent.md)。 |
| [file-shelf.md](design/file-shelf.md) | 第一版文件图块及历次改稿，现行中性配色和布局见 [文件中转设计](../design/file-shelf.md)。 |
| [music.md](design/music.md) | 历次唱片布局、歌词字号及播放交互试验，当前最终约定见 [音乐设计](../design/music.md)。 |
| [collapsed-message-animation.md](collapsed-message-animation.md) | 一次性收起态消息动效调整与回归页；现行设计已纳入 [岛屿](../design/island.md) 和 [通知](../design/notifications.md)。 |

## 调研、排查与实测

| 档案 | 内容及为什么归档 |
| --- | --- |
| [accessibility.md](investigations/accessibility.md) | 旧页面焦点统计与减少动效测试，页数及 UI 已变化，仍保留复测方法。 |
| [clipboard-capacity.md](investigations/clipboard-capacity.md) | 剪贴板缩略图存储/性能对照，按需加载和容量边界已落地。 |
| [codex-thinking-sessions-2026-11-15.md](investigations/codex-thinking-sessions-2026-11-15.md) | Codex 完成判定实测及待人工项目；修复已落地，当前环境仍须复测。 |
| [corner-shape-compare.html](investigations/corner-shape-compare.html) | 原圆角方案比较页面，选定规则已在岛屿设计中记录。 |
| [deepseek-harness-integration.md](investigations/deepseek-harness-integration.md) | DSH 社区宿主兼容性及调研时点数据；当前支持范围归 [DSH 专题](../deepseek-harness.md)。 |
| [dsh-balance-sessions-2026-11.md](investigations/dsh-balance-sessions-2026-11.md) | DSH 多根目录、余额与版本兼容排查，修复及测试已落地；保留 Beta/断网实测限制。 |
| [expansion-performance-investigation.md](investigations/expansion-performance-investigation.md) | 旧展开动画性能基线，后来结构多次优化；测量条件及方法可复用，不能当当前性能。 |
| [glass-material-backdrop.md](investigations/glass-material-backdrop.md) | 已废弃的壁纸背景实验，由 [实时背景方案](../investigations/glass-live-backdrop.md) 替代；保留掉帧与合成经验。 |
| [mail.md](mail.md) | 2026-10-19 邮件本机协议、模拟界面及 TLS 测试；现行方法保留于邮件专题，真实授权码验收未完成。 |
| [memory-footprint-2026-12.md](investigations/memory-footprint-2026-12.md) | v3.6.3 整组进程内存基线与 WorkBuddy 排查，口径与旧 README 样本不同，不当作现版测量。 |
| [netease-inflink-install.md](investigations/netease-inflink-install.md) | 网易云 InfLink 可行性调研，安装/卸载已接入；真实播放器版本兼容仍需验收。 |
| [notification-first-run-verification.md](investigations/notification-first-run-verification.md) | 旧版安装包的首次使用消息验收记录、独立 profile 方法及脚本；不是所有系统/客户端的通过证明。 |
| [pr-review-2026-11-27.md](investigations/pr-review-2026-11-27.md) | 四项社区 PR 的审查与宿主适配，当时整合草稿已落地，保留来源、许可及未验项目。 |
| [screenshot-translation-batching.md](investigations/screenshot-translation-batching.md) | OCR/翻译批处理性能对照，已有共享队列与测试；旧 debug/估算样本不等于发布版。 |
| [startup-load-and-hangs.md](investigations/startup-load-and-hangs.md) | 多版本启动、卡顿和资源排查过程以及未复现反馈；修复分散落地，保留取证和待复测项，不据此宣布全部问题解决。 |
| [tuck-peek-position-2026-11-19.md](investigations/tuck-peek-position-2026-11-19.md) | 贴边露出物理坐标/DPI/动画中间帧排查，几何规则与测试已落地；历史视频原因未证实。 |
| [workbuddy-sign-in-persistence-2026-11.md](investigations/workbuddy-sign-in-persistence-2026-11.md) | WorkBuddy 登录持久化与独立窗口资源回收，现行流程已在 Agent/架构说明；保留兼容限制和人工验收。 |

## 插件

| 档案 | 内容及为什么归档 |
| --- | --- |
| [screenshot-roadmap.md](plugins/screenshot-roadmap.md) | 截图插件的旧阶段计划，长截图、录屏、配置及资源生命周期已落地；当前使用行为并入 [截图专题](../plugins/screenshot.md)，未实现设想不当作上线承诺。 |

仍为活动资料的排查文档留在 `docs/investigations/`（例如诊断日志手册、实时玻璃技术原理、待决定的钉钉专用正文方案、关机/注销复测）；不按目录名一概归档。
