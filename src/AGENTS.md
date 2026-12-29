# 前端规则（src/）

适用于 `src/` 下的所有文件，在根目录 [AGENTS.md](../AGENTS.md) 的基础上补充前端细则。各文件从旧位置迁到新位置的映射见 [docs/archive/architecture/migration-map.md](../docs/archive/architecture/migration-map.md)。

## 目标结构

```text
src/
├── main.tsx                 # 唯一入口：按 ?window= 分发到 windows/ 下的根组件
├── windows/                 # 每个 Tauri 窗口一个目录，只负责组合与窗口级行为
│   ├── island/              # 主窗口：IslandApp（只做组装）、IslandShell、展开后的页面面板（IslandPages）、按职责的接线 hook（useIslandNotices / Todos / Tucking / Shelf / Hover、useAgentIndicator；新功能的接线加在这里，不加进 IslandApp）、窗口尺寸/拖拽/贴边 hook、自动化 hook
│   ├── settings/            # 设置窗口
│   ├── clipboard/           # 剪贴板历史独立窗口：自绘标题栏（拖动、图钉置顶、关闭），内容复用 features/clipboard 的面板
│   ├── screenshot/          # 按需加载的截图覆盖层：微信式框选与放大镜、键盘、标注交互、原位译文层、保存弹窗及自适应文字行；ScreenshotScrollOverlay / ScrollPreview 在选区外显示长截图控件
│   ├── screenshot-document/ # 长图分块视口编辑、保存预览、识别与翻译
│   ├── screenshot-ocr/      # 独立提取文字结果窗口（固定浅色）：左侧原图比例展示与悬停高亮、右侧纯文本编辑与复制
│   ├── pinned-image/        # 桌面贴图、OCR 文本层与原生菜单动作
│   └── translation/         # 快捷翻译窗口
├── features/                # 业务领域，每个领域自包含
│   ├── todos/               # 待办、每日笔记、归档、Markdown 导出及可选反向同步；icons/ 为待办图标和自定义 SVG
│   ├── media/               # 媒体控制、全局快捷键（useMusicShortcuts）、波形、播放器诊断卡片与兼容性设置；lyrics/ 为同步歌词（解析 LRC、跟随进度、点击校准、设置项）
│   ├── clipboard/           # 剪贴板历史、快捷键
│   ├── config-transfer/     # 配置备份 / 迁移：格式校验、前缀过滤、批量存储恢复、原生对话框与启动恢复
│   ├── file-shelf/          # 文件中转：拖到岛上的文件（只存路径）、拖出、复制、打开
│   ├── disk-management/      # 磁盘页组合、搜索与操作结果，local-disk/ 和 external-storage/ 使用同一套文件命令和身份校验
│   ├── battery/             # 笔记本电池：只读状态、续航、功率与容量
│   ├── messages/            # 消息导航与预览；mail/、qq-notifications/、wechat/、telegram/ 等子目录
│   ├── agent-status/        # AI 代理状态；sounds/ 为 Agent 音效：内置音效播放、设置 → 声音页、导入音效包
│   ├── appearance/          # 外观设置、布局编辑器、预设；岛屿设置（fly-island-settings）的范围在 settingsLimits.ts、首次启动值在 settingsDefaults.ts、读取按领域在 normalizeLayout / Agent / BehaviorSettings.ts，新设置加在这几个文件里，settings.ts 只做入口
│   ├── translation/         # 快捷翻译：服务与模型设置、凭据、快捷键的类型化封装，请求与自动翻译 hook，岛内翻译页
│   ├── screenshot/          # 截图 IPC、独立插件偏好、能力查询、标注算法、选区几何与取色、显示器坐标换算与普通/长截图共用的批量翻译队列
│   ├── weather/             # 时间与天气内置插件：城市设置/缓存、Open-Meteo IPC、WMO映射、叶子时间与天气、共享低频刷新
│   ├── centered-clock/      # 居中时钟内置插件：本地格式化、独立偏好、设置控件和叶子显示
│   └── updater/             # 自动更新
├── components/              # 与领域无关的通用 UI（countdown/ 绝对截止时间的叶子倒计时，controls/ 开关、数字输入、下拉等控件，插件页和岛上还在用；settings/ 设置窗口的分组列表：组、行、开关行、滑块行、数字行、颜色、输入框、分段选择、下拉、文字链接，设置页都用它；markdown/ 把外部 Markdown 渲染成元素，不插入 HTML）
├── lib/                     # 有副作用的通用基础设施，例如 localStorage 安全读写
├── shared/storage/          # 入口最早执行的 localStorage 更名迁移
├── utils/                   # 无副作用的纯函数（文本测量、颜色、日期、数值）
├── i18n/                    # 类型化多语言字典与 Provider；sections/ 按分区放文案（settings/ 再按设置页分），types.ts 与 locales/ 只做汇总
├── styles/                  # 全局 CSS：变量、基础样式、字体
└── assets/                  # 品牌图标、字体及其许可证；brands/marks/ 是额度环使用的无底板品牌标志，与应用磁贴分开
```

外观颜色模块位于 `features/appearance/`：`HexColorInput` / `hexColor.ts`（色值编辑）、`colorPalette.ts`（三色校验）、`colorRefresh.ts`（一次性刷新）、`colorPresets.ts` / `ColorPresetRow`（颜色预设逻辑与界面）；新颜色 key 的安全读写集中在同目录 `storage.ts`。

新用户默认偏好由 `features/onboarding/defaults.ts` 和 `storage.ts` 保存及一次性写入；`windows/island/initializeDefaults.ts` 在配置恢复后、任何窗口读取设置前协调初始化（共享 Web Lock），原生设置只由主窗口应用。`appearance/settingsDefaults.ts` 的 `FIRST_LAUNCH_SETTINGS` 经 `appearance/index.ts` 公开；`DEFAULT_SETTINGS` 继续作为老配置缺字段与重置操作的兼容回退，不得随新用户默认值一起改动。

单个 feature 目录的标准组成（按需创建，不需要的文件不建）：

```text
features/<领域>/
├── <Name>Panel.tsx / <Name>.tsx   # 组件，每个文件一个主组件
├── use<Name>.ts                   # 领域状态与副作用 hook
├── api.ts                         # 本领域全部 invoke / listen 的类型化封装、事件名常量、与 Rust 对应的类型
├── storage.ts                     # 本领域的 localStorage key 与 load / save / normalize
├── types.ts                       # 本领域共享类型（类型较少时可省略，直接写在使用处）
├── <纯逻辑>.ts                     # 可单测的纯函数，例如 markdown.ts、shortcut.ts
└── <Name>.css                     # 与组件同名的样式文件
```

`features/messages/` 下的 `mail/MailPanel.tsx`、`qq-notifications/QQNotifications.tsx`、`wechat/WeChatReminders.tsx`采用的就是"领域 hook + 面板 + 控件"的组织方式，可作为样板。迁移时再把其中的 invoke 调用和存储 key 拆到 `api.ts` 与 `storage.ts`。

## 分层与依赖方向

```text
main.tsx → windows/ → features/ → components/、lib/、utils/、i18n/、styles/
```

- 只能向右（向下）依赖，下层不得 import 上层。`components/`、`utils/` 不得依赖任何 feature。
- `utils/` 只放纯函数，不依赖 React、Tauri、DOM 和 `localStorage`。
- feature 之间尽量不直接依赖。确需共享的类型或函数，上提到 `utils/`、`components/`，或通过对方目录的 `index.ts` 公开导出后引用，不得深入引用对方的内部文件。
- `windows/` 负责组合 feature、处理窗口级状态（折叠/展开、尺寸、面板切换），不写领域逻辑。

## 边界收口

- **IPC**：`invoke`、`listen` 只出现在各目录的 `api.ts` 中。组件和 hook 调用 `api.ts` 导出的类型化函数，不直接写命令名字符串。
  - `api.ts` 中与 Rust 结构对应的类型，用注释标明对应的 Rust 文件和结构名。
  - 事件名定义为常量，与 Rust 侧常量保持一致。
  - `listen` 返回的取消函数必须在组件卸载时调用，并处理"Promise 尚未 resolve 就已卸载"的情况。
- **持久化**：`localStorage` 只在各目录的 `storage.ts` 中读写，统一通过 `lib/` 中的安全读写函数完成。`src/i18n/index.ts` 中的语言偏好属于存量例外，已有测试覆盖。
  - load 函数必须容错：JSON 解析失败、字段缺失、旧格式数据都要回退到默认值，不能抛出异常。
  - key 名和数据格式属于对外契约，见根目录规则。格式需要演进时，在 normalize 中兼容旧数据。

## 文件与命名

- 组件文件用 `PascalCase.tsx`，hook 用 `useXxx.ts`，其他模块用 `camelCase.ts`，目录用 `kebab-case`。
- 一个 `.tsx` 文件只导出一个主组件；仅被它使用、且不超过约 50 行的小子组件可以放在同一文件。
- 不含 JSX 的逻辑不放进 `.tsx` 文件。
- 统一使用具名导出；`App` 根组件等存量的默认导出在迁移时一并改为具名导出。
- 行数上限见根目录规则。另外有两条软性上限，代码评审时检查：单个组件函数不超过 200 行，单个 hook 不超过 150 行。

## 组件与状态

- 单个组件的 `useState` 超过 8 个时，把相关状态抽成自定义 hook 或改用 `useReducer`。
- 一个 `useEffect` 只做一件事。订阅、定时器、监听器必须返回清理函数。
- 能由现有状态计算出来的值，直接计算或用 `useMemo`，不要用 effect 把一个 state 同步到另一个 state。
- 状态共享按以下顺序选择：props 下传 → 提升到共同父级的 hook → React Context。Context 只用于语言、主题这类全局低频数据。不引入第三方状态管理库。
- 主窗口在展开时有性能约束（见 `docs/archive/investigations/expansion-performance-investigation.md`）。高频更新的状态（音频电平、计时器等）应放在叶子组件或独立 hook 中，避免带动整个窗口重渲染。
- 类型禁止使用 `any`；外部数据先当作 `unknown`，经过校验或 normalize 后再使用。

## 样式

- 组件的样式放在同目录、同名的 `.css` 文件中，由组件自己 `import`。
- 全局样式只放在 `styles/` 下：`tokens.css`（CSS 变量：颜色、圆角、间距、字号）、`base.css`（重置与基础元素）、`fonts.css`。
- class 名使用领域前缀（如 `todo-`、`media-`、`clipboard-`、`mail-`），新增 class 不得与已有 class 冲突。搬迁时保持原 class 名不变。
- 颜色、圆角、间距优先使用 CSS 变量，不新增散落的硬编码值。
- 保持现有视觉语言：悬浮岛、紧凑面板、透明背景、清晰的控件状态。界面方向以 `DESIGN.md` 为准。
- 图标使用 lucide-react，不手写图标库已有的 SVG。
- 无障碍：能用键盘到达的控件要有 `:focus-visible` 样式（鼠标操作时 `base.css` 会隐藏按钮的焦点框）；只有图标的按钮写 `aria-label`。新的 `animation` 要在同一个文件里加 `@media (prefers-reduced-motion: reduce)` 停掉或改成不动的形式（`tests/unit/reduced-motion.test.mjs` 会检查）；`transition` 已由 `base.css` 统一处理。岛屿形状的展开、收起及配套的面板进出、翻页淡入和贴边收起、滑出是例外，始终完整播放，只在岛屿局部覆盖（2026-11-13 产品决定，见 `docs/archive/investigations/accessibility.md`）。

## 多语言

- 所有用户可见文案，包括 `aria-label` 和 `title`，都通过 `useTranslation()` 取得，不硬编码。
- 新增文案改对应分区文件 `i18n/sections/<分区>.ts`（设置页文案在 `i18n/sections/settings/<子分区>.ts`）：同一个文件里有类型、`zhCN` 和 `en`，同时更新 `i18n/locales/es.ts`、`ja.ts` 和 `ko.ts`，由类型检查保证没有遗漏。只有新增整个分区时才需要改 `i18n/types.ts` 和 `locales/*.ts` 这几个汇总文件。
- 用户输入的内容（待办、笔记、预设名、消息原文）保持原样，不翻译。原生服务返回的错误信息原样显示。

## 测试

- 纯逻辑写在不含 JSX 的 `.ts` 文件中，由 `tests/unit/*.test.mjs` 用 `node:test` 覆盖。
- Node 直接加载 `.ts` 源码，所以被测模块必须满足：
  - 运行时的相对导入写完整的 `.ts` 扩展名（纯类型导入用 `import type`，可以不写扩展名）；
  - 只使用可擦除的 TS 语法，不用 `enum`、`namespace`、构造函数参数属性。
- `tests/unit/updater-controller.test.mjs` 和 `tests/unit/island-automation.test.mjs` 用 `vm` 加载源码，并按 import 路径注入 mock。修改这些被测模块的 import 时，必须同步更新测试里的 mock 表。
- 移动被测模块时，同步更新 `tests/` 中的导入路径，并确认测试通过。
- 浏览器回归页 `tests/regression/*.html` 用于检查界面和数据兼容性：`pnpm test:regression` 自动跑全部页面（新增页面时把它和启动检查的查询参数加进 `scripts/regression-pages.mjs` 的 `PAGES`，结果写成 `<html data-test-result>` 或 `#results` 中的 PASS / FAIL 行）；也可以在 `pnpm dev` 启动后打开 `/tests/regression/<name>.html` 手动查看。设置窗口在 Tauri 之外打开会是空白，看设置页用 `settings.html`（`?page=<分类>` 直接打开某一页）。设置页的 mock 在 `tests/regression/settingsMocks.ts`。回归页不经过 `main.tsx`，新增回归页时要自己导入 `src/styles/tokens.css`，否则组件样式中的变量无法解析。回归页的 `.tsx` 由 `tsconfig.tests.json` 做严格类型检查（`pnpm check` 中的 `check:tests-types`），修改组件属性或 `api.ts` 类型时要同步更新回归页中的 mock。

## 新增 Tauri 命令清单

1. Rust 侧实现命令，并在 `generate_handler!` 中注册（见 `src-tauri/AGENTS.md`）。
2. 在对应 feature 的 `api.ts` 中添加类型化封装和返回类型。
3. 如果用到插件或核心权限，更新 `src-tauri/capabilities/default.json`。
4. 运行 `pnpm build` 和 Rust 侧要求的验证。

设备电量和音频界面放在 features/device-battery，护眼休息窗口组合放在 windows/eye-care，日历标记放在 features/todos/calendar-marks。市场卡片使用 features/plugins 的安装状态。护眼在岛内的页面放在 features/eye-care/EyeCareIslandPanel 与 islandHeight（`IslandPages` 与 `expandedHeight` 各一处分支），不要改 `features/plugins/PluginPanel` 里的通用插件页。

**硬性规则：新增插件必须在 `features/plugins/native/catalog.ts` 声明设置归类（`settings`），禁止把设置堆在插件页。** 规则和图标要求见 [插件设置归类规范（长期）](../docs/design/settings.md#插件设置归类规范长期)；设置面板和侧栏只按声明渲染，不写插件 id 分支。

**硬性规则：内置功能和插件在收起岛上的独立显示项，都必须接入「外观 → 岛上的排列」。** 为它提供可拖动、可隐藏的布局位，并验证真实岛按布局渲染。隐藏状态与功能启用、插件安装、独立页面和后台功能分开；旧布局保留原有顺序。复用收起岛的宽度测量与布局规则，验证手动窄宽度、自动宽度及文字缩放。复用已有宿主显示位的内容同样服从该位的布局开关。

**硬性规则：岛屿外观设置要预览真实小岛。** 设置提交通过 `windows/settings/storage.ts` 的 `requestPanelPreview` 请求相应状态，首次改动前的展开、收起或贴边状态由 `usePanelPreview` 保存并在预览结束后恢复。验证独立设置窗口的跨窗口更新。内嵌设置使用同窗口请求时，要保留原来的设置页并避免打断拖动。

插件 API v1：`features/plugins/` 保存协议类型与共享快照；额度/会话适配在 agent-status 中，插件消息在 messages 中；新增界面仍复用 SettingsRow 与岛屿原生组件。插件在岛上渲染的所有文字必须继承 `--island-font-family` 并使用 `tokens.css` 中的 `--island-text-*` 排版变量，不得写死字体或偏离字重规范（详见 `docs/plugins/specification.md` 与 `docs/plugins/design.md`）。

插件音频绑定控件位于 features/plugins/PluginAudioOutputSettings.tsx，由目录 settings.audioOutputs 声明启用；动作结果校验在 audioOutputs.ts，副作用在 usePluginAudioOutputs.ts。设置窗口只组合，不添加插件 id 分支。

wireless-battery 的岛内专用页面位于 features/device-battery/WirelessBatteryDashboard，复用同目录 DeviceDashboard.css；读取 plugins 的公开快照与音频动作，不调用 device-battery 的原生命令。IslandPages 和 expandedHeight 接入同样的设备仪表盘高度，通用 PluginPanel 保持独立。

无线设备低电量的待展示通知由 features/messages/useDeferredBatteryNotice 等待可用消息位，pluginNoticeReceipt 识别既有通知动作中的回执约定；usePluginNoticeReceipt 只在可见帧后确认。CollapsedMessageContent、MessageNoticeReader 与 PluginNotificationCard 负责实际展示回执，插件消息卡片还必须满足页面展开和可视区域条件。发现、仲裁、展示确认三者分开，不在快照读取或免打扰过滤时确认。
