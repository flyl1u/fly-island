# Fly Island 插件规范 v2 / Plugin specification

**本文件是插件准入、开发、宿主接入、版本与发布的唯一总规范。** v2 指文档和产品接入规范，**不是插件协议 API 2**。现行指合入 #226、#227、#229、#230 后的主线实现，不能据此认为此前发行的安装包已具备全部新宿主能力。尚未实现的协议或门禁集中列在[后续计划](#8-后续计划未实现)。

[总览 / Overview](README.md) · [快速开始 / Quickstart](quickstart.md) · [API 1 协议 / Protocol](api.md) · [视觉设计 / Design](design.md) · [应用发版 / Release guide](../updater.md)

## 1. 术语与两条贡献路线

**结论：** 先确定交付形态，再选择实现路线。「AI 工具」是跨形态的能力类别，不是另一种安装机制；「外部贡献者」是作者身份，不决定插件怎样运行。

| 统一术语 | 定义 | 例子 |
| --- | --- | --- |
| 内置功能 / Built-in feature（旧称自带 Agent、原生功能） | 随主程序开箱可用，没有市场安装生命周期；用户通过功能偏好控制其行为 | Claude Code、Codex、DeepSeek Harness（DSH）、WorkBuddy |
| 内置原生插件 / Built-in native plugin（随包插件、源码改造插件） | 代码编入主程序（不限于 Rust），市场安装只是写入登记，启用才让功能生效，不下载 EXE；随应用发版 | Cursor、Kimi Code、CodeBuddy、Antigravity、Z Code、Hermes、中转站、时间与天气、截图 |
| 独立下载插件 / Downloadable plugin（独立包、外部进程插件） | 有自己的清单、版本、Windows ZIP 与运行程序；宿主管理安装、启停、渲染，可独立更新 | MiniMax Code、豆包会话、护眼提醒、设备电量与音频、无线设备电量 |
| 开发预览插件 / Development preview | 独立下载插件的可信本地开发形态，不等于获准进入正式市场 | `example-hello`、未收录的历史外部适配器等 |
| AI 工具 / AI tool | 内置功能或已安装的两类插件提供 AI 会话/额度等能力，在统一的工具卡接入 | 4 家内置、7 家原生、已批准的 AI 下载插件 |

- **内置原生路线：** 改进原功能就在原位置改，不另做平行版本；新增功能按 [AGENTS.md](../../AGENTS.md) 的结构组织领域代码，列明接入点、默认值和启停门控，未装/禁用时原功能及资源使用不受影响。
- **独立下载路线：** 提交可审核、可重建的独立包源码和清单，使用宿主 [API 1](api.md) 及已审核的宿主适配。不是所有插件都要改造整棵应用源码，也不允许第三方程序随意注入主程序。
- 新用户默认偏好可以预装部分原生插件。当前首启登记 `calendarMarks`、`clockWeather`、`antigravity`、`battery`，其中 `battery` 已装但停用；旧用户的登记不因更新而被重置。独立包由用户安装（或按备份恢复规则重新安装）。

依据：[插件目录](../../src/features/plugins/native/catalog.ts)、[原生安装存储](../../src/features/plugins/native/storage.ts)、[首启默认值](../../src/features/onboarding/defaults.ts)、[市场安装](../../src/windows/settings/PluginMarket.tsx)、[Rust 宿主](../../src-tauri/src/plugin_host/mod.rs)。

## 2. Manifest：独立下载插件的完整清单

**结论【现行 API 1】：** 包根必须有 UTF-8 JSON `fly-island-plugin.json`，最大 64 KiB（65,536 字节），所有对象（含嵌套结构）拒绝未知字段；API 1 不认识 `aiTool` 等新字段。原生插件使用宿主目录登记，不伪造独立包清单。

校验以 [manifest.rs](../../src-tauri/src/plugin_host/manifest.rs) 为准，前端类型见 [api.ts](../../src/features/plugins/api.ts)。`Localized` 为 `{"zh-CN": string, "en": string}`，两种语言必填；运行时检查双语 name 非空，审核还要求其他双语文案真实、易懂、非空。

| 字段 | JSON 类型 | 必填 / 默认 | 约束与用途 |
| --- | --- | --- | --- |
| `id` | string | 必填 | 全仓稳定唯一、1–100 字节，首字符小写 ASCII 字母，其余 `[a-z0-9.-]`，不以点/短横结尾，不含连续点或 Windows 保留设备名；发布后不得改名冒充更新。 |
| `name` | Localized | 必填 | 展示名，不当身份、存储键或唯一排序依据。 |
| `description` | Localized | 必填 | 一句话说明用户能获得什么。 |
| `version` | string | 必填 | SemVer，包自身版本，与构建产物及索引一致（见第 5 节）。 |
| `apiVersion` | uint | 必填 | **只能为 1**；不是应用版本或文档版本。 |
| `runtime` | object | 必填 | 仅含 command。 |
| `runtime.command` | string | 必填 | 包内相对 `.exe` 路径，使用正常路径组成及正斜杠，不接受绝对路径、父目录或命令参数。 |
| `permissions` | string[] | 必填，可空 | 实际需要的最小权限；允许值见下。 |
| `contributes` | string[] | 必填，可空 | 仅 `quota` / `sessions` / `notifications` / `panel`，每项同时须在 permissions 声明。 |
| `settings` | Setting[] | 可省略，`[]` | 宿主表单的设置列表，各 key 唯一。 |
| `settings[].key` | string | 每项必填 | 稳定唯一，1–100 字节，小写字母开头，其余 `[a-z0-9._-]`，不改已发布 key。 |
| `settings[].label` | Localized | 每项必填 | 设置行标题、搜索来源。 |
| `settings[].description` | Localized | 可省略 | 标题下的一句适用条件或后果。 |
| `settings[].type` | string enum | 必填 | `toggle` / `text` / `secret` / `number` / `select` / `choice`。 |
| `settings[].default` | boolean 或 string | 必填 | 按 type 校验，不放真实凭据；secret 必须为空串。 |
| `settings[].options` | Option[] | 可省略，`[]` | select/choice 的合法选项；其他类型不要声明无用选项（审核要求）。 |
| `settings[].options[].value` | string | 每项必填 | 稳定保存值，审核要求唯一，不以本地化文案作为 value。 |
| `settings[].options[].label` | Localized | 每项必填 | 选项显示名。 |
| `settings[].min` / `max` | uint32 | number 必填，其他省略 | 非负、min ≤ max。 |
| `settings[].showWhen` | object | 可省略 | 另一已声明非 secret 设置取指定值才显示；不自引用、不改变隐藏项的保存值。 |
| `settings[].showWhen.key` | string | 有 showWhen 时必填 | 另一设置 key。 |
| `settings[].showWhen.value` | string | 有 showWhen 时必填 | 该设置实际接受的字符串值；不能用字符串比较 boolean toggle。 |
| `actions` | Action[] | 可省略，`[]` | 已声明动作，包含面板按钮，具体入口由宿主确定。 |
| `actions[].id` | string | 每项必填 | 同设置 key 的字符/长度规则，动作间唯一；宿主只传回这个 ID。 |
| `actions[].label` | Localized | 每项必填 | 清楚表明动作后果。 |
| `panel` | object 或 null | 可省略 | 有且仅有 `contributes` 包含 panel 时需提供合法面板元数据。 |
| `panel.icon` | string enum | 有 panel 时必填 | `battery` / `heart-pulse` / `activity` / `timer` / `gauge` / `puzzle`；宿主预置的岛内入口图标，不是市场品牌图或图片 URL。 |

六种控件的默认/保存值（[PluginSettingRow.tsx](../../src/features/plugins/PluginSettingRow.tsx)、[pluginSettings.ts](../../src/features/plugins/pluginSettings.ts)）：

| type | 合法值 | 宿主表现 |
| --- | --- | --- |
| toggle | JSON boolean | 开关 |
| text | string，≤8192 UTF-8 字节 | 输入和保存 |
| secret | string，≤8192 UTF-8 字节，默认 `""` | 密码输入，不回显已保存值；空串清除凭据 |
| number | 非空十进制无符号 32 位整数字符串，min…max 内 | 数字设置行（不是 JSON number；不接受负数、小数） |
| select | options 中一个 value | 下拉 |
| choice | options 中一个 value，必须有 2–3 个选项 | 分段选择 |

权限全集（不等于操作系统沙箱）：

| 权限 | 用途 |
| --- | --- |
| `network` | 联网 |
| `read-home-files` / `write-home-files` | 读本地文件 / 写必要配置，例如明确接入的钩子 |
| `quota` / `sessions` / `notifications` / `panel` | 额度 / 会话 / 消息 / 岛内页面数据贡献 |
| `desktop-windows` | 桌面窗口交互 |
| `private-browser` | 独立登录流程 |
| `system-devices` | 系统设备及音频输出 |

其他元数据：`minAppVersion`、`url`、`sha256`、`size` 属于市场索引，不是清单字段；作者、品牌磁贴、强调色、市场政策和设置归类由受审的宿主目录管理。不得自行加入 `author`、`homepage`、`domains`、图片、脚本等未知字段。真实依赖、来源、域名、路径及权限用途在 PR 说明。

## 3. AI 工具卡（现行宿主适配层）

**结论【现行】：** 设置只有一个「AI 工具 / AI Tools」页面（内部路由 `agents`），全局偏好在上，每个工具一张卡。宿主复用 API 1 包的清单、设置、动作和快照，不改已发行包、协议、ID、凭据或现有来源偏好的语义。

依据：[AgentSettingsPage.tsx](../../src/windows/settings/AgentSettingsPage.tsx)、[AgentToolList.tsx](../../src/windows/settings/AgentToolList.tsx)、[AgentToolCard.tsx](../../src/windows/settings/AgentToolCard.tsx)、[PackagedAgentToolCard.tsx](../../src/windows/settings/PackagedAgentToolCard.tsx)、[agentToolPlacement.ts](../../src/windows/settings/agentToolPlacement.ts)、[nativeAgents.ts](../../src/features/agent-status/nativeAgents.ts)；具体视觉及会话行为见 [Agent 设计](../design/agent.md)。

### 3.1 身份、能力与设置分区

- 宿主生成稳定锚点 `builtin:<provider>`、`native:<catalog-id>`、`package:<manifest-id>`（例如 `builtin:claudeCode`、`native:kimiCode`、`package:minimax`），不按显示名称或排序序号识别；开发模式下同名原生/独立来源不合并。
- 四家内置固定依次为 Claude Code、Codex、DSH、WorkBuddy；已安装 AI 插件按本地化名称排序、同名时稳定键排序。未安装无卡，已装停用仍有灰卡。底部链接插件市场，不增加独立 AI 侧栏项。
- 全局「显示」组：状态灯/模块总开关、钩子状态汇总及修复定位、会话标题、最多显示条数、排序、分组、未登记的状态上报诊断；「提醒与审批」组：等待/完成弹出、音效总开关、Claude/Codex 共同的岛上审批与 Claude 回复状态标记。只保留实际可调项。
- 通过目录 `settings: { placement: "agentTools" }` 登记插件；内置、原生由宿主能力域组合现有实现，独立包则由 `pluginSettingSection`、`sourceManifestSetting` 和通用控件映射旧 v1 清单。没有需要显示的内容就不渲染分区。

| 固定分区 | 当前归属与实现 |
| --- | --- |
| 连接（connection） | Claude/Codex 钩子安装修复与状态、WorkBuddy 积分登录、Z Code Key/平台、中转站账号、独立包的连接配置及非面板静态动作等；已有状态上报加诊断行。不存在的登录能力不造按钮。 |
| 会话（sessions） | 有专属会话配置时显示，如豆包会话刷新间隔、关窗后保留时间；内置共享列表偏好在「显示」，不是每卡复制一套通用设置。 |
| 额度（quota） | 原八个可选额度来源和 MiniMax 的每工具展示开关；仅有额度的工具（例如 Z Code、中转站）不造会话贡献。 |
| 提醒（reminders） | 工具特有设置，如 MiniMax 审批提醒语言、豆包写完提醒；使用宿主已有通知通道，不新增全局音效或审批页。 |

已装独立包的权限、版本、进程状态显示在卡末尾。未知开发包沿用贡献类别与默认连接分区；不得为未知状态报告虚构一个市场工具。

| 工具 | 当前 v1 适配（不改 manifest） |
| --- | --- |
| MiniMax | 连接：`region`、`api_key`、`interval` 及 `install-hooks` / `remove-hooks`；提醒：`language`；额度开关为宿主新增偏好。实际审批仍在 MiniMax 自己的客户端。 |
| 豆包会话 | 卡头复用 `enabled`（来源设置）；会话：`interval`、`keep`；提醒：`notify`；没有额度。 |

### 3.2 开关与兼容规则

**卡头开关维持原有语义，不等同于统一进程开关。**

| 类型 | 卡头行为 |
| --- | --- |
| 内置 | 写原 `agentShow*` 来源偏好。关掉控制相应会话/标题/提醒等，原内置独立额度选择继续生效（不自动清除或遮蔽该选择）。 |
| 内置原生 AI 插件 | 市场启用 + 原 `agentShow*`；市场停用时卡头不能操作，需先在市场启用。关来源不会卸载插件。原生额度受安装/启用及来源开关约束。初次市场安装打开来源并勾选有的额度环。 |
| 含已有来源设置的独立包（豆包会话） | 市场安装启用与清单 toggle 分开，市场停用时卡头禁用；来源 toggle 按原协议保存。 |
| 无来源设置的独立包（MiniMax 等） | 卡头直接绑定市场运行开关 `setPluginEnabled`；不是新建一个 sourceEnabled 偏好。 |

额度：原 `agentQuotaSources` 八个选择及全局展示规则不改；MiniMax 使用新增非秘密 `agentShowMinimaxQuota`（老配置缺字段默认 true），只筛宿主快照中 `minimax/` 的额度，不关闭其进程、会话或提醒。未发布额度无占位环，不影响其他外部额度。原生告警与环显示独立取数；外部额度尚未接入原生告警阈值。见 [quotaSelection.ts](../../src/features/agent-status/quotaSelection.ts)、[normalizeAgentSettings.ts](../../src/features/appearance/normalizeAgentSettings.ts)、[useIslandAgents.ts](../../src/windows/island/useIslandAgents.ts)、[usage.ts](../../src/features/agent-status/usage.ts)。

### 3.3 状态签与搜索

- `Live.status` 是独立包宿主进程状态（starting/running/restarting/stopped/failed），不能把进程存活当成 AI 正在运行。卡头关闭则灰显、无状态签、不可展开。
- [agentToolStatus.ts](../../src/windows/settings/agentToolStatus.ts) 从现有 hook、会话、已登记状态报告、WorkBuddy 登录与插件运行快照推导四种签：明确登录过期、可确认中断/失败/重启、真实运行会话、缺钩子或未登录；健康空闲、已完成或状态未知不冒充运行。优先级及判定以该函数为准，尤其 WorkBuddy 积分登录过期不等于本地会话失效。
- 中断/过期时默认展开；可手动收起，同一状态的连续刷新不反复撑开。开关和展开动作分离。旧 `agentConnect`、提醒/声音/审批路由兼容定位到对应卡或全局区。
- 设置搜索以完整静态渲染建立索引（包括未展开/停用的卡和已登记的条件、弹窗标签），用工具锚点和行锚点区分同名项。命中开启卡展开/滚动/短暂高亮；关卡先定位卡头，用户自行开启；不替用户改开关、登录或运行修改系统的动作。条件项不可见时仍需要用户满足条件，弹窗项定位其管理入口。依据：[useSettingsSearch.ts](../../src/windows/settings/useSettingsSearch.ts)、[SettingsPanel.tsx](../../src/windows/settings/SettingsPanel.tsx)、[usePluginPageNavigation.ts](../../src/windows/settings/usePluginPageNavigation.ts)。

### 3.4 数据接入

**仍是 API 1 的完整快照。** 额度（≤32）、会话（≤200）、通知（≤100）、可选 panel（≤16 行、≤4 动作）字段与上限见 [API 1 协议](api.md)。插件只提供有权提供、真实且有界的数据和动作 ID；省略即清空，不向岛屿注入任意 UI。

- 额度使用实际剩余，不知道分母时传真实余额，未知不是 0；外部包使用宿主插件来源图标的上下双弧和提示语，当前没有利用 `resetsAt` 显示倒计时；原生环按来源已有真实窗口、重置和余额规则显示。
- 会话使用稳定的 `<plugin-id>/<session-id>`，复用时间过滤、排序、归档和未看状态；有动作才可跳到所属插件的目标。v1 的 waiting 不是 Claude/Codex 内置审批协议。
- 通知使用宿主消息通道、仲裁和勿扰，稳定时间及事件 ID 去重。不要把未分类的旧 v1 通知硬改成宿主审批、告警或会话事件。无线设备低电量有实际展示回执的专用约定（见 API）。

## 4. 设置归属、视觉与专用适配

**结论【现行】：** 市场只做安装管理；设置集中在功能拥有者所在页。归属必须由宿主目录审核登记，非 AI 插件不挤入 AI 工具，不让任意包增加侧栏和 UI。

| 用途 | `catalog.settings` | 呈现与生命周期 |
| --- | --- | --- |
| AI | `placement: "agentTools"` | AI 工具单卡，已装停用仍保留；详第 3 节。 |
| 消息 | `placement: "messages"` | 消息页已有组件分组；停用/卸载隐藏。 |
| 音乐增强 | `placement: "music"` | 音乐对应分组（如 Apple Music 歌词）。 |
| 独立功能 | `placement: "standalone"` | 装好并启用后侧栏「功能」组末尾；同用途复用兼容 category（如 `devices`），否则 `plugin:<id>`。关闭或卸载时消失，当前页回到插件页。 |
| 没有设置或设置动作 | `settings: null` | 无设置页/齿轮；保留必要的已有修复入口例外（如截图热键占用）。 |
| 未知开发包 | 按 `contributes` 兼容归类 | quota/sessions → AI 工具；否则 notifications → 消息；否则独立页。未知包不因此获准进入正式市场。 |

依据：[catalog.ts](../../src/features/plugins/native/catalog.ts)、[placement.ts](../../src/features/plugins/placement.ts)、[PluginSettingsGroup.tsx](../../src/windows/settings/PluginSettingsGroup.tsx)、[PluginSettingControls.tsx](../../src/windows/settings/PluginSettingControls.tsx)。已登记插件新增设置时遵守相同归属，不再在插件市场另画表单；齿轮打开所属页/组/卡。

使用已有设置分组、行、开关、选择、数字输入、密码输入和文字按钮；错误、忙碌、条件行、清除/保存反馈沿用宿主。原生 UI 用户可见文本（含 aria-label、title）补齐 zh-CN/en/es/ja/ko **五语**；独立清单为中英双语，其他语言回英文，API 1 初始化无 locale。详 [多语言](../i18n.md) 与 [视觉设计](design.md)（图标、深浅色、字体、尺寸及交互的专门约定）。

新增收起岛独立状态位必须接入「外观 → 岛上的排列」，可拖动、可隐藏、保留旧顺序；隐藏不等于功能关闭。更改岛屿外观的设置走现有真实岛预览，验证贴边、正常、内嵌、独立设置窗口及窄宽度/大字体。

**专用宿主适配不是通用 API。** 设备电量走受审的 C#/Rust 桥接（不走普通 stdio worker）；护眼由宿主的独立休息窗口与专用面板呈现；无线电量有目录 `audioOutputs` 声明的宿主音频控件、仪表盘与可见回执。通用 panel 只接受已声明数据与动作。新增专用适配须先审核最低宿主、能力回退、停用/卸载资源及实机测试，不开放任意脚本/窗口。（[service.rs](../../src-tauri/src/plugin_host/service.rs)、[IslandPages.tsx](../../src/windows/island/IslandPages.tsx)、[API 专用适配](api.md#已登记的宿主适配--registered-host-adapters)）

## 5. 版号纪律与市场状态

**结论：** 任何影响独立插件新发布产物的源码、共享库/SDK、有效构建输入及资源变化，都必须先升受影响插件的独立 SemVer；同版已公开 ZIP 不得覆盖。原生插件随应用版本发布，不造独立版本。

1. 在 PR 列出每个受影响的插件、上次发布版和目标版、有效构建输入（包括共享 SDK/库、该包的实际依赖图和锁定上游/打包资源、清单、许可及最低宿主变化）。兼容修复通常升 patch，破坏兼容必须明确版本/最低宿主及迁移；新字节的重建也要新版本。只改测试、包外文档或不影响该包构建的 workspace 锁记录，可说明证据后不机械升版。只改宿主适配/UI 不要求 API 1 包重发。
2. `manifest.version`、对应 Cargo package（设备电量为实际引擎等产物）、锁文件版本、ZIP 名、索引版本保持一致；最低宿主由 `min-app-version.txt` 提供。提高最低宿主必须审核兼容影响。原生插件改动遵守 [应用版本号规则](../updater.md#发布一个可自动更新的版本)，贡献者不自行改 app 版本。
3. **现行发布门禁已要求 PR 合入与版本纪律，但尚无自动比较已发布构建输入的版本守卫。** [release-plugins.mjs](../../scripts/release/release-plugins.mjs) 不覆盖同名版本包：远端字节可由旧索引核对时保留原 ZIP 和原条目，否则核对新构建，不能验证时中止。若用新源码重建仍沿用旧版本，即使脚本成功也可能保留线上旧包，不能宣称新代码已经发给用户。

| 状态 | 定义 |
| --- | --- |
| **已发布** / Published | 经批准的不可变版本 ZIP 在独立通道公开，对应索引记录版本/哈希/大小、索引可验签；不等于所有宿主都能安装。 |
| **能安装** / Installable | 受当前宿主批准名单、市场开放状态、API 与最低宿主约束，官方索引验签并核对包成功后方能安装；网络、磁盘、启动失败单独处理。市场 UI 暂缓新装不代表没有包。 |
| 已安装 / Installed | 本机已经登记的原生功能或实际安装包；不等于启用。 |
| **已启用** / Enabled | 已安装且启用开关允许其生效；进程仍可能启动失败或工具未连接；不是会话来源或额度显示偏好。 |
| 运行状态 | 宿主进程 starting/running/restarting/failed/stopped，AI 状态见第 3 节，不能混用。 |
| 开发中 / 暂缓新装 / 下架 | 分别表示未获准、暂不提供新装入口、停止新装；已装用户按相应宿主策略继续管理、更新或卸载。 |

现行源码的批准独立包（版本来自各插件清单；下列版本在 2026-12-08 的线上资产盘点中已发布，不是本次联网安装或实机验收）：

| 包和版本 | 最低主程序 | 合入 #226 后的主线市场 |
| --- | --- | --- |
| `device-battery` 0.2.0 | 3.3.0 | 开放 |
| `eye-care` 0.4.0 | 3.4.5 | 开放 |
| `minimax` 0.1.0 | 3.3.0 | 开放 |
| `doubao-sessions` 1.3.0 | 3.3.0 | 恢复新装 |
| `wireless-battery` 0.2.8 | 3.3.0 | 恢复新装 |

`COMING_SOON_MARKET_IDS` 当前为空；v3.6.8 发行版暂缓两款新装的历史策略不是现行主线政策。居中时钟是已下架的内置原生插件，已装用户照常管理。以后「即将上线」是市场 UI 暂缓入口，**不是额外的 Rust 拒装名单**；正式宿主真正的批准边界见 [market-packages.json](../../plugins/market-packages.json) 与第 6 节。

## 6. 本地预览、独立发布、签名索引及镜像

**结论【现行】：** 正式市场和开发预览严格隔离；正式版只从固定官方渠道中读取经签名验证的索引，镜像仅是传输来源。维护者先真实构建、安装和审核，再独立发布；主程序与插件发布是两条链。

### 6.1 开发与本地预览

- 原生插件随应用构建，独立包使用 `plugins/Cargo.toml` workspace、共享锁和 SDK；Windows x86_64 ZIP 包根含清单、exe、LICENSE、THIRD_PARTY_NOTICES 等必要许可和资源。设备电量另有桥/引擎，无线电量有固定、受审上游读取器（各自源码目录 README 有实际构建方法）。
- [release-features.json](../../release-features.json) 的正式配置为 `plugins:false, pluginMarket:true`：原生市场与批准独立包可用，但不接受本地目录、环境变量、自定义索引或未批准包。只有显式开启开发宿主能力（`plugins:true`）的隔离开发构建允许可信本地预览；结束恢复原配置，不提交临时发布开关。普通无公钥构建不能验证官方目录。
- 本地 ZIP 用 [build-plugins.ps1](../../scripts/release/build-plugins.ps1) 选包构建，例如 `./scripts/release/build-plugins.ps1 -Ids minimax -OutputDirectory artifacts/plugins`；输出必须在工作区内，未传 `-BaseUrl` 时生成实际 ZIP 的 file URI。市场包最低宿主缺省 3.3.0；非市场本地构建缺省当前应用版本（有 min-app-version.txt 时均优先使用）。
- 开发宿主索引优先级：非空 `FLY_ISLAND_PLUGINS_INDEX` → 开发者模式保存的非空 indexUrl → **当前开发宿主 EXE 旁**的 `local-plugins/plugins-index.json`（需文件存在，不要求 UI developerMode）→ 固定官方索引。本地路径、file URI、loopback HTTP 及显式开发 HTTPS 覆盖仅开发宿主可用。开发者模式也可加载可信目录，默认停用（备份恢复除外），显式启用。只加载自己受审构建的东西。
- #226：显式开发覆盖读/解析失败时重试官方渠道，**合法空索引仍为空**；本地预览文件不存在则不选它。回退必须使用实际官方来源政策（验签、无本地下载权限），不是降级为无签名信任。依据 [service.rs](../../src-tauri/src/plugin_host/service.rs) 的 source/resolve_catalog_with/catalog_entries。
- 实操详[快速开始](quickstart.md)。浏览器 mock 只验证 UI，不等于真实装包。桌面开发命令会停止运行中的小岛且可能共用配置，真机试用前必须隔离测试数据与运行实例。实际安装集成测试须准备包，设置 `FLY_ISLAND_REQUIRE_PLUGIN_ARTIFACTS` 确保缺少包时失败而非跳过。

### 6.2 维护者发布流程

1. 审核 ID、作者、许可/图标、真实能力与权限、最低版本与实机证据，然后登记宿主目录及 `plugins/market-packages.json`。Rust Host::market 与前端市场批准过滤共用这一清单；新增名单需要应用发版，已批准的同 ID 新兼容版本可独立发布，不因在线存在某个 ZIP 自动准入。
2. **先遵守第 5 节升版，经 CI `check` 成功的 PR squash 合入 main，然后在最新、干净 main 上发布。** [release-gate.mjs](../../scripts/release/release-gate.mjs) 强制 fetch、HEAD = origin/main、该提交 GitHub Actions `check` 成功、工作区无未提交或未跟踪文件；真实上传前复核同一提交。贡献者 PR 不上传市场资产、不取得签名私钥。
3. `pnpm release:plugins --check-only` 只查门槛；`pnpm release:plugins --no-upload` 仍须通过同一门槛，准备钉住的无线电量上游、MarketOnly 构建 ZIP、生成 `artifacts/plugins/plugins-index.json`，核对名单、资产名/URL、size、SHA-256 等，不上传。这里使用发布 URL，不是本地 file URI 预览；真实安装证据另用本地预览。开发分支用 build-plugins.ps1，不绕过门槛。仅紧急经负责人批准可用 `--skip-ci-gate`，不能绕过 main/干净树/提交一致要求。
4. 经维护者批准运行 `pnpm release:plugins`（`--prepared` 仅验证已准备资源，不跳过门槛）。脚本向独立滚动预发布 [plugins-channel](https://github.com/flyl1u/fly-island/releases/tag/plugins-channel) 上传新 ZIP，保留可验证的已发布同名资产；不可验证则中止。核对每个远端 ZIP 的 SHA-256 和大小，更新并回读索引，使用 Tauri updater 私钥签名索引，再上传并回读 `.sig`。只有滚动索引和签名可覆盖，ZIP 不可覆盖。不要并发发布；两个索引资产不是原子替换，短暂不匹配时客户端拒绝加载、用户稍后重试。
5. 发布后核对线上索引签名、各包 SHA/size、最低/当前宿主安装和更新、已装开关与旧设置；保留旧 ZIP 供历史索引使用。异常先停更/修复发新版本，不改已发布资产。不更新 app 的 `latest.json`、应用 tag 和更新协议。完整操作入口见 [updater.md](../updater.md#可下载功能插件)。

索引地址：**`https://github.com/flyl1u/fly-island/releases/download/plugins-channel/plugins-index.json`**（同路径加 `.sig`）。根数组 ≤200 项、传输 ≤1 MiB，每 ID 唯一。索引每项的必填字段：

| 字段 | 约束 |
| --- | --- |
| id、version、name、description、apiVersion | 与包身份对应；SemVer、Localized、API 1。 |
| url | 发布脚本固定为上述通道的 `<id>-<version>-windows-x86_64.zip`；本地开发可为受信预览包地址。 |
| sha256、size | 64 位十六进制 SHA-256、正整数字节数（≤100 MiB）。 |
| minAppVersion | SemVer，宿主版本低于它时不可安装。 |

### 6.3 官方索引信任及安装

**【现行，#229】每条官方路线都必须验签，包括 GitHub 直连。** [index_signature.rs](../../src-tauri/src/plugin_host/index_signature.rs) 以发布构建注入的 updater 公钥验证同一路线获取的 `.sig`（Tauri signer 生成的 minisign 签名，覆盖索引确切原始字节）；这不是 EXE 的 Windows 代码签名。镜像/代理/直连只是传输方式，不是信任来源。

- 网络失败按既有路线尝试；镜像返回索引但签名缺失/不匹配时仅重试官方直连并验签；直连接收的配对无法验证、缺/错公钥或耗尽路线则拒绝加载，显示目录不可用并记录固定诊断。没有已验证索引缓存，不接受未验签索引或假装已有安全回退缓存。旧已装正常包不因目录失败自动卸载。
- 取得可信索引后过滤批准及兼容项目；ZIP 下载匹配索引 size、SHA-256 并验证包内身份和安全解包。`download.rs` 约束正式 HTTPS 传输与合法重定向；开发本地来源使用其显式政策。
- 安装任务独立于设置窗口：下载、校验阶段可取消，进入安装后不能取消，失败说明原因可重试；初次正式市场安装传 `enable:true`，通用安装默认不启用，更新保留原启用状态（恢复备份等已有规则除外）。包替换失败进行恢复；启动失败与安装失败分别反馈。

依据：[packages.rs](../../src-tauri/src/plugin_host/packages.rs)、[download.rs](../../src-tauri/src/plugin_host/download.rs)、[service.rs](../../src-tauri/src/plugin_host/service.rs)、[jobs.rs](../../src-tauri/src/plugin_host/jobs.rs)、[PluginMarket.tsx](../../src/windows/settings/PluginMarket.tsx)。

## 7. 安全、权限和贡献审核

**结论：** 正式市场不是任意程序商店。批准名单和带签名的索引建立分发信任，权限标签仅告知并限制协议数据，独立进程仍以当前用户权限运行，不是 OS 沙箱。审核实际行为、数据边界及可复现构建同样必需。

### 7.1 技术与数据底线

- 64 KiB 清单、1 MiB/200 条索引、≤100 MiB ZIP、最多 256 项且解压总量 ≤200 MiB；拒绝目录逃逸、不安全路径/设备名、链接、大小不符、大小写冲突/重名和身份不符，先 staging 验证再替换。在进程协议中拒绝越权贡献、未知字段、超限数据与无效动作。[manifest.rs](../../src-tauri/src/plugin_host/manifest.rs)、[packages.rs](../../src-tauri/src/plugin_host/packages.rs)、[protocol.rs](../../src-tauri/src/plugin_host/protocol.rs)。
- `plugins-state.json` 保存安装登记、清单、启用与有效非 secret 设置；secret 由 Windows 凭据管理器命名空间 `com.flyisland.app.plugins` 及所属 `id/key` 管理，初始化才交给对应插件，不回显、不进入公共快照、搜索、日志或导出。卸载清理所属凭据，更新保留合法偏好。备份不打包插件 EXE、账号/会话数据或密钥；缺包、缺密钥按既有恢复入口处理。原生 Z Code、中转站、WorkBuddy 等沿用各自已有凭据契约，不借 UI 改版复制到 localStorage。依据 [storage.rs](../../src-tauri/src/plugin_host/storage.rs)、[transfer.rs](../../src-tauri/src/plugin_host/transfer.rs)、[data-storage.md](../architecture/data-storage.md)。
- 权限、实际联网域、读写路径、敏感数据用途及最小范围须明确说明；用户主动许可后才能执行会修改配置、接入或清理等操作。停用、解除接入、卸载仅清理自身管理的内容，保留用户内容。禁止隐蔽数据采集、遥测、未获许可上传本地会话/凭据、任意命令或 UI 注入、插件自行下载安装新程序绕过市场。
- 只保留脱敏且必要的日志；不得打印整个初始化 settings 或认证数据。长任务可取消、读写受限、合理退避，低频按需获取，未装/停用/退出时停止相应轮询、进程、子任务与窗口；退出、握手、超时及 SDK 约定见 [API 1](api.md)。CPU/内存预算是审核要求，不是权限标签限制的运行配额。
- 检查上游许可、品牌图标与资源来源及固定版本/哈希；私钥只由维护者受控发布环境持有，不进入 PR、日志、插件目录。索引签名不替代 OS 代码签名或代码审核。

### 7.2 外部贡献者准入

使用[插件 PR 模板](../../.github/PULL_REQUEST_TEMPLATE/plugin.md)，先读 [AGENTS.md](../../AGENTS.md)、[设计规范](design.md)。合并、市场收录、独立发包是三个不同的审核决定。

| 贡献者必填/必测 | 维护者审核 |
| --- | --- |
| 插件交付类型、源码/依赖/锁定上游、作者 GitHub 与公开联系方式、名称/简介、许可证及图标来源、改动与接入点 | 源码可重建，按顺序列出核实过的实际作者。仅在核实维护者 flyliu 对该插件有实质性代码贡献（新功能、重要修复、安全或架构重写）后才列出他。历史直推和整合提交中由他独立完成的实质改动也计入。单纯合并、收录、适配上线、重审或少量单点小修不自动追加署名。不提交 exe/ZIP、构建产物、账号数据。保留现有 key、格式、命令和窗口 label。 |
| 实际权限及数据范围、联网域名、文件路径、凭据处理、系统写入/接入/删除动作、停用与清理方式 | 逐项核对代码和真实行为，未装/禁用不受影响；操作明示、可撤回、失败不声称成功；旧用户偏好保持。 |
| 受影响插件、版号/共享构建依赖、最低宿主、旧版兼容与真实本地包安装验证 | 复核第 5/6 节；对实际包验证，浏览器 mock 不代替真实装载。 |
| 原生五语、清单双语、真实小岛使用录屏（遮住隐私），深浅色、两种玻璃、窄窗、大字体、空/长内容、排列隐藏和真实贴边预览 | 界面复用宿主，观测真实状态，测试开关/卸载/停用/重新启用、安装失败与取消、断网/密钥过期、更新及资源回收。 |
| `pnpm check` + `pnpm build` + `pnpm test:regression`；Rust 改动还需 `cargo test --manifest-path src-tauri/Cargo.toml` + `pnpm tauri build --no-bundle`；独立包还需其 Cargo 测试、Clippy、锁定构建与真实 ZIP 验证 | CI 与实际改动范围匹配，记录测试环境、现有功能回归、未验收项；常驻或交互路径记录同机同设置的 CPU/内存/唤醒/帧时等前后对比。 |

较大功能先开 Issue 商议接入与产品方向；审核未通过、不具备实机条件或尚未批准的新插件不能宣称已上架。贡献者无需自行发布渠道资产。

## 8. 后续计划（未实现）

以下是 v2 评审中的候选后续工作，**不是当前可用 schema、配置项、缓存或自动门禁**。本规范不启动其实施或发包：

- **API 2**：候选新增 `aiTool` 自描述能力（capabilities、sourceSetting、sections 内对现有设置/动作的引用）、`toolStatus` 状态对象（连接、活动、观测时间、受审原因码）、通知 `aiEvent` 分类。当前宿主靠第 3 节 v1 适配；不能往 API 1 manifest 或 publish 里直接写这些字段。
- **独立版本化签名索引**：API 1 索引 parser 遇到非 1 条目会**整表拒绝**，不是只隐藏该项。引入 API 2 前须明确分流/兼容策略，例如保留 v1 签名索引及最后兼容包、新增 `plugins-index-v2.json` 和签名（名称只是候选），新宿主支持旧包、双路签名验证并选择兼容版。当前没有此端点或协议。
- **发布账本及有效构建输入守卫**：候选记录每个版本的 commit、有效依赖图和工具链、输入摘要、SHA/size、最低宿主/API、签名索引记录，自动发现应升版的实际共享依赖变化。现有脚本校验 main/CI、包资产与不可覆盖约束，不提供此账本。旧 SDK 变化影响护眼、MiniMax 的新构建；是否现在重建升版由维护者评估，不因相同线上版本号断定全包欠升版。
- **待定产品/安全收口**：暂缓新装政策若需宿主级强制而不只是市场 UI，要另行设计；内置来源关而额度仍开、外部提醒与原生额度告警的语义若变化，须单独评审迁移，不在 UI 改版中暗改。发布索引/签名的本地预验及更新一致性/安全缓存策略若要改进，需额外实现、验证；当前以每路验签且失败关闭为准。

## English summary

This is the authoritative plugin specification. Specification **v2 does not mean wire API 2**. Built-in native plugins are optional features shipped with the app; downloadable plugins have their own manifest, executable, immutable versioned ZIP and market lifecycle. Both must use reviewed host integration and preserve existing data/behavior when disabled. All native host copy supports five locales; downloadable API 1 manifests have Chinese and English metadata.

AI Tools is one settings page with host-adapted cards, existing source/runtime switches and per-tool quota controls. Existing API 1 packages need no wire update. See sections 2–4 and the [protocol](api.md) for the complete schema, settings and actual host behavior. API 2, a separate v2 signed index and the automated build-input/version ledger in section 8 are **not implemented**.

Bump every affected package when source, resources or effective shared libraries/SDK change the published build. Published, installable, installed, enabled and running are distinct states. The official market uses the approved packages list and the independent plugins-channel. Every official index route (including direct GitHub) must pass embedded-key signature verification; ZIP size/hash and identity are checked. Local previews are explicitly development-only. Releases require clean, up-to-date main and successful CI for that exact commit. Contributors submit reproducible source, permissions/data use, version/compatibility, real-island demo and required tests with the [PR template](../../.github/PULL_REQUEST_TEMPLATE/plugin.md); maintainers alone approve market entry and publish.
