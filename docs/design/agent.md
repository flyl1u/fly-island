# AI Agent：会话标题与 Agent 页

全局方向见 [DESIGN.md](../../DESIGN.md)。本文记录当前岛上 Agent 页及 AI 工具设置设计；接入、安装、API 和版本规范见 [插件规范 v2](../plugins/specification.md)，用户安装钩子/窗口跳转见 [Agent 接入](../agent-status-hooks.md)。历史试验、统计和已取代的设置方案集中于 [原 Agent 设计](../archive/design/agent.md) 和 [架构档案](../archive/README.md#结构与-agent-设计)。

## AI 工具设置

- 设置侧栏只有「AI 工具 / AI Tools」（`agents`），旧接入 AI 工具、音效/审批等路由兼容定位。全局「显示」组：模块/状态灯、钩子状态汇总与修复入口、运行时显示会话标题、最多显示条数（2–5，默认 2）、排序（最近活动默认、状态优先、首次出现）、分组（电脑、项目、不分组；旧配置默认电脑，新用户首启不分组）。「提醒与审批」：等待、完成弹出、音效、岛上审批、Claude 回复状态标记。不再单独设置会话时间范围、显示方式、来源图标/名称、耗时/模型、归档特效、各种提醒时长及声包。
- 四家内置（Claude Code、Codex、DSH、WorkBuddy）固定在前；已安装原生/独立 AI 插件按本地化名称排序，未装无卡，已装停用留灰卡。卡头开关保留旧来源或包启停语义；关闭隐藏状态签、不可展开，开关本身不是展开按钮。已装市场停用的原生或有独立来源设置的包需先在市场启用。
- 固定连接 / 会话 / 额度 / 提醒分区，无内容不显示。Claude/Codex 共用一次钩子安装/修复入口及相同结果，各卡显示自身状态；中断/过期时默认展开且可手动收起。Z Code Key/平台、中转站账号、WorkBuddy 积分登录都在对应卡的连接分区。MiniMax 的地区/Key/间隔/审批接入动作在连接，审批语言在提醒；豆包的刷新/保留时长在会话，写完提醒在提醒。外部包的版本/权限/进程状态在卡尾。
- 卡片沿用设置分组背景、边框、圆角，卡距 12px；头高 56px（窄窗/大字体可换行）、横向 16px、24px 品牌图标，名称现有行字号/600，状态签 20px 高、12px/500、全圆角；16px 展开箭头。仅根据真实会话、登录、钩子和运行快照显示正在运行、可能已中断、未连接或登录已过期；空闲不冒充运行。已装停用保留原设置。搜索覆盖折叠卡与条件/弹窗标签，命中打开卡定位对应行；关卡定位卡头，用户自行开，不自动执行动作。
- 宿主按已保存的八种 `agentQuotaSources` 和新增 `agentShowMinimaxQuota` 分别选择环。内置来源开关关闭不重写独立额度选择，原生插件的环另需安装/启用/来源打开；MiniMax 旧配置默认显示额度，关闭环不影响进程、会话、提醒及其他包。首启选 Claude、Codex、DSH、Antigravity 和默认可见的 MiniMax（须有已安装包数据）；兼容缺字段按既有默认。

源码：[AgentSettingsPage](../../src/windows/settings/AgentSettingsPage.tsx)、[AgentToolList](../../src/windows/settings/AgentToolList.tsx)、[AgentToolCard](../../src/windows/settings/AgentToolCard.tsx)、[agentToolStatus](../../src/windows/settings/agentToolStatus.ts)、[默认值](../../src/features/appearance/settingsDefaults.ts) 与 [quotaSelection](../../src/features/agent-status/quotaSelection.ts)。`plugins:false, pluginMarket:true` 是正式市场开、开发宿主关；只有两者均关闭才无独立宿主贡献，不用开发开关误屏蔽已批准包。

## 收起态标题与状态灯

- 只将未退出且阶段为 `running` 或 `waiting` 的会话（及相应外部状态上报）作为标题候选，取最近更新且有标题的一项；完成的回合即使有后台任务也不占标题。标题同 Agent 页会话直读，优先来源自己的标题、第一句提问、项目目录，不保存整段提示词的钩子副本；单行省略，不撑出宽度上限。
- 等待用户审批/回答时显示红色等待灯；收起蓝色数字只计未退出 `running` 会话。任务运行蓝灯、等待红、失败/陈旧提醒优先，空闲保持绿（状态灯并非下节的会话行四色）。
- 消息/临时提示可覆盖标题；普通内容排序服从「外观 → 岛屿展示优先级」（首启歌词优先，兼容默认 Agent 优先）。点击 Agent 标题/运行数字打开 Agent 页，不直接跳到终端。关闭标题偏好时不影响 Agent 页。关闭 AI 模块隐藏相应岛上入口，原排列保留。

依据：[session.ts](../../src/features/agent-status/session.ts)、[sessionList.ts](../../src/features/agent-status/sessionList.ts)、[status.ts](../../src/features/agent-status/status.ts)；原方案见 [标题档案](../archive/architecture/agent-session-title.md)。

## Agent 页的状态、布局与已看规则

会话使用同一列表（原代码仍保留历史呈现能力，但现行设置固定 list）。最近 2 小时的会话按选择的排序和分组展示；已退出留在时间窗口内的完成列表，可手动归档。默认主机只显示图标，模型/活动可读时呈现，耗时不单独显示。列表高度由可见条数决定，更多滚动，不靠填空扩大。

| 行状态（以 `sessionLight.ts` 为准） | 含义 |
| --- | --- |
| 红 needs | 回合中等你审批、输入或确认计划；未得到结果时保持等待，不因等待过久误为中断。 |
| 黄/橙 yourTurn | 回合结束但标记 ↩ 或末段问句提示用户回复。 |
| 绿 working | 正在运行，或已完成回合仍有自身后台任务（不因此计入收起蓝色运行数字）。 |
| 灰 done | 本轮已结束，不需要处理。 |
| 暗绿 stale / 红 failed | 运行长时间无更新 / 明确失败，保留和普通完成的语义区别。 |

- 行尾依次为主机/提供方信息与归档按钮，按岛 20px 内边距，与额度环和顶部入口对齐；标题、项目名、模型与状态按真实数据展示，不能读取的字段留空。没看过的结束/失败/等待回合标题与圆点高亮；点击会话或其窗口到前台后记为已看，原等待/错误文字仍在但不再催。
- 已看由 `provider:sessionId` 与回合身份区分：等待按最后真实更新时间，已结束按该轮提示时间（缺失回退更新时间）；完成早于本次启动的回合视为已看，仍等用户的回合例外。最多保存 300 条 `fly-island-agent-seen-turns`，未看时每 2 秒核对所在窗口；不把 Explorer 等 shell 当作已看。后续新的等待/回合重新计。详 [unseen.ts](../../src/features/agent-status/unseen.ts)。
- 手动归档只隐藏本轮，不删除文件，滑出淡出再收高度；「已归档 · 撤销」胶囊 5 秒，减少动效时直接移除/恢复。开始新一轮按既有 `hiddenSessions.ts` 判断恢复，不因空闲摘要写入就再出现。归档按钮平时淡，悬停时清楚。
- 点击行尝试定位对应宿主窗口/会话，支持的桌面端和编辑器可打开具体对话；找不到原地反馈，不猜多个候选。独立包仅调用声明的会话 action，未提供时不能假跳转。

### 来源差异

| 类型 | 当前支持与限制 |
| --- | --- |
| Claude Code / Codex | 本地会话直读，无钩子也可显示标题/列表。钩子补状态与审批；Codex 纯思考和长上下文按增量 turn 边界识别，静默 30 分钟才 stale，明确等待例外。历史测量见 [Codex 排查](../archive/investigations/codex-thinking-sessions-2026-11-15.md)。 |
| DSH / WorkBuddy | 本地只读会话，额度/积分连接独立。DSH 兼容多个桌面宿主、只聚焦主窗，审批事件仅显示（不在岛上审批），不能可靠区分失败/取消。WorkBuddy 可定位已有对话，积分登录过期不等于本地会话失效；具体 [DSH](../deepseek-harness.md) 与 [WorkBuddy 登录](../agent-status-hooks.md#workbuddy-登录态与续期)。 |
| Cursor、Kimi Code、CodeBuddy、Antigravity、Hermes | 原生会话来源；Kimi Code、Antigravity 另有额度。Cursor 前台时只近似最近改动的会话，Hermes/Kimi 无可靠退出进程信息。CodeBuddy CLI 无额度/审批，[专题](../plugins/codebuddy.md)；Antigravity 桌面/CLI 及余额详[专题](../plugins/antigravity.md)。 |
| Z Code、中转站 | 只贡献额度（Z Code 配置 Key/平台；中转站账号），不制造会话。 |
| MiniMax、豆包会话 | API 1 独立包，宿主归一显示；只使用包实际提供的会话/额度/通知及动作，无内置审批能力。 |

## 额度环

Agent 页顶部 24px 上下双弧，中央为宿主应用 Logo（不带应用磁贴底）；上下弧同半径，各 150°、左右断口 30°、线宽 2.7，未知为 45% 透明的完整暗弧、轨道 30%。填充由左端开始，环旁不另排数字。悬停或键盘聚焦马上在右侧展示深色圆角提示，两个窗口各一行；相同内容只一行。未读出值的已选原生来源保留暗环或实际原因提示，而不是虚构 0%。外部包没有数据不留空白环。

- Claude 橙、Codex 蓝、WorkBuddy 青绿、DSH 玫红；其他来源用自身颜色。常规上弧 5 小时、下弧每周，实际窗口不同则用真实名称（如 Codex 免费版 30 天），有有效重置时间才展示倒计时；时间过期不冒充新数字。Antigravity 只显示真实双窗口，旧模型余额不冒充窗口。
- DSH 按量钱包两弧表示可用性，悬停只显示真实余额（不同币种分别列出），详细充值/赠送信息留读屏；没有分母不伪造百分比。WorkBuddy 两弧表达相同积分余量，登录错误和无数据不冒充余额为零；可用入口引导登录。中转站按实际账号余额。
- 独立包当前用宿主插件来源图标与上下弧，提示余额或主/次余量、未知，尚未渲染 resetsAt 倒计时或接入原生阈值告警。读取失败保留有效缓存/未知，不当作余额耗尽。

实现在 [AgentQuotaRings](../../src/features/agent-status/AgentQuotaRings.tsx)、[QuotaRings](../../src/features/agent-status/QuotaRings.tsx)、[PluginQuotaRings](../../src/features/agent-status/PluginQuotaRings.tsx)、[DshQuotaRing](../../src/features/agent-status/DshQuotaRing.tsx)。

## Sounds and pop-ups / 提醒、音效与审批

- 自动弹出只针对用户自己发的任务完成/失败、等审批、真正有问题要回答。收起岛（含贴边）可展开到 Agent 页只显示触发会话，默认停留固定 5 秒；悬停/用户继续操作不抢回焦点。用户正在使用展开岛、会话在前台或游戏勿扰时按宿主规则抑制。历史的开始就弹、等待后再补弹/响、时长、音量/声包、按事件和静默时段均不再提供用户设置。
- 完成保持 6 秒才计；同一用户提示只响/弹一次，自动子会话、后台任务接着跑的轮次不重复提醒。只以真实提问工具或回复状态标记 ↩ 作为提问提醒；问句结尾仍可让行状态显示等你回复，但不额外响提问。审批等待持续 3 秒才提醒，同会话审批去重 2 分钟；真实审批卡仍独立处理。阈值、状态和去重以 [announce.ts](../../src/features/agent-status/announce.ts) 为准。
- 「提醒与审批」两个弹出开关（等待、完成），提示音总开关。音效固定默认包/音量，启动、压缩、普通额度变化不响，额度另有原生弹出规则；已看不再提醒。新用户首启岛上审批开、老配置兼容默认关；会话所在窗口已在前台时不拦截其原审批提示。
- Claude/Codex 已接入的钩子允许用户在岛上回应明确的审批请求，Claude 的真实提问可用原生控件回答；不凭会话摘要自动授权。审批优先于会话列表，支持明确允许、拒绝、返回终端；超时或退出还回终端，终端先回答时卡片撤销。相关全局热键只在有卡时注册（Ctrl+Alt+Y/N/T），不可另造长期注册或自动执行动作。

详 [钩子与接入](../agent-status-hooks.md)、[审批 API](../../src/features/agent-status/approvals/api.ts)。旧分期与人工结果见 [交互方案](../archive/architecture/agent-island-interaction.md)、[原任务清单](../archive/architecture/agent-island-interaction-tasks.md)、[状态实施记录](../archive/architecture/agent-session-states.md)。
