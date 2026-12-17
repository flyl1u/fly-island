# AGENTS.md

本文件是仓库的总规则，面向在本仓库工作的 AI 编程代理和协作者。规则按目录就近生效：

- 修改 `src/` 时还须遵守 [src/AGENTS.md](src/AGENTS.md)（前端规则）。
- 修改 `src-tauri/` 时还须遵守 [src-tauri/AGENTS.md](src-tauri/AGENTS.md)（Rust / Tauri 规则）。
- 目标架构见 [docs/architecture/overview.md](docs/architecture/overview.md)，结构重构的分步记录、验证结果与待人工验收项见 [docs/archive/architecture/refactor-plan.md](docs/archive/architecture/refactor-plan.md)。

子目录规则比本文件更具体，两者冲突时以子目录规则为准。

## 项目概览

**Fly Island**（仓库名、安装包名 `fly-island`）是 Windows 优先的桌面效率工具，以透明、无边框、始终置顶的 Tauri 悬浮岛形式运行。主要功能：待办、每日笔记与归档，外观设置与预设，媒体控制，剪贴板历史，快捷翻译，QQ 通知、QQ 邮箱和微信提醒，AI 代理状态，以及自动更新。

**命名**：产品名一律写 **Fly Island**（文件名、包名、链接里写 `fly-island`）。README、文章、发布说明、安装包、界面文案和新代码统一使用新名字；旧产品名只允许出现在 `src-tauri/src/legacy_migration/`、`src/shared/storage/legacyMigration.ts`、NSIS 迁移钩子和守卫白名单中，`pnpm check` 会拦截其他位置的残留。

**配图**：写 README、文章、发布说明时，只用 README 当前引用的图片；仓库外或 git 历史里的旧截图、旧宣传素材都已过时，不要拿来参考。

应用有四个常规窗口，前端通过同一入口的 `?window=` 参数分发：

| 窗口 label | 前端入口 | 说明 |
|---|---|---|
| `main` | 默认 | 悬浮岛本体，折叠态 / 展开态 / 贴边收起 |
| `translation` | `?window=translation` | 快捷翻译窗口，常驻、隐藏显示 |
| `clipboard` | `?window=clipboard` | 剪贴板历史独立窗口，`create: false`，设置里开启后按需创建，默认置顶 |
| `settings` | `?window=settings` | 设置窗口，`create: false`，按需创建 |

截图/长截图、贴图、OCR 结果、护眼休息等插件窗口按需创建，录屏复用截图覆盖层；具体标签与命令见 [contracts.md](docs/architecture/contracts.md)。

**结构重构已完成（Phase 0–6，收尾与待人工验收项见 [refactor-plan.md](docs/archive/architecture/refactor-plan.md)）。** 代码已按 [overview.md](docs/architecture/overview.md) 的目标结构组织：Rust 侧的 `unsafe` 只在 `src-tauri/src/win32/` 中，生产代码不用 `unwrap` / `expect`，clippy 与 ESLint 均为 0 告警。新代码沿用这套结构与子目录规则。

## 技术栈

- 前端：React 19、TypeScript（strict）、Vite 7，图标使用 lucide-react，HTML 清理使用 dompurify
- 桌面壳：Tauri 2（opener、updater、single-instance 插件）
- 原生能力：Rust 2021，`windows` crate（Win32 / WinRT）
- 包管理器：pnpm；前端单元测试使用 Node 内置 `node:test`

## 目录总览

```text
.
├── src/                 # React 前端（规则见 src/AGENTS.md）
├── src-tauri/           # Tauri / Rust 桌面端（规则见 src-tauri/AGENTS.md）
│   ├── src/             # 原生命令、后台服务、窗口管理
│   ├── examples/        # 手动运行的 QQ / 微信探测程序，不进入发布产物
│   ├── capabilities/    # Tauri 权限能力配置
│   ├── nsis/            # NSIS 安装器钩子（installerHooks）：把「已安装的应用」里显示的发布者改写为 flyl1u
│   └── tauri.conf.json  # 窗口、更新、打包配置
├── web-demo/            # 官网的小岛实时演示：真实 IslandApp + 演示数据 mock + 模拟鼠标；`pnpm build:web-demo` 构建，官网仓库的 scripts/sync-island-demo.mjs 同步过去。shots.html 是同一套演示数据上的 README 截图页
├── tests/               # unit/ 前端单元测试、scripts/ 脚本测试（node:test，*.test.mjs）；regression/ 浏览器回归页（*.html + *.tsx）
├── scripts/             # release/ 发布、签名与 latest.json 生成；根目录放开发流程脚本：行数检查、浏览器回归页运行器（run-regression.mjs）、dev 前停止运行中的岛屿
├── docs/                # 专题文档（功能说明放在根目录）；architecture/ 架构，investigations/ 活动排查与手册，archive/ 历史资料，releases/ 发布说明（v3 起），assets/ README 配图
├── DESIGN.md            # 已确认的界面设计约定：全局方向；各区域的约定在 docs/design/
└── README*.md           # 中英文项目说明
```

注意：被 `include_str!` 编译进 Rust 二进制的脚本放在使用它们的模块旁边（`src-tauri/src/agent_status/hooks/`、`src-tauri/src/qq_notifications/`），修改它们按 Rust 改动验证。

## 常用命令

| 用途 | 命令 |
|---|---|
| 安装依赖 | `pnpm install` |
| 前端开发服务器 | `pnpm dev` |
| 桌面开发模式 | `pnpm tauri dev` |
| 类型检查并构建前端 | `pnpm build` |
| 构建官网实时演示 | `pnpm build:web-demo`（写到 `dist-web-demo/`；岛的界面或 Tauri 命令变了之后，到官网仓库运行 `node scripts/sync-island-demo.mjs`） |
| 重拍 README 截图 | `node scripts/readme-screenshots.mjs [文件名中的词]`（自带 Vite 和无头 Chrome / Edge，中英两套写到 `docs/assets/screenshots/`；`memory.webp` 是真实任务管理器截图，不会被覆盖） |
| 前端单元测试 | `pnpm test`（即 `node --test --test-concurrency=8 "tests/**/*.test.mjs"`；默认的“核数 − 1”个进程在多核小内存机器上反而更慢） |
| 前端静态检查 | `pnpm lint`（ESLint，配置见 `eslint.config.js`） |
| 文件行数检查 | `pnpm check:size` |
| 回归页类型检查 | `pnpm check:tests-types`（`tsconfig.tests.json`，检查 `tests/regression/*.tsx`） |
| 手动专项检查 | 见 [scripts/README.md](scripts/README.md)，包括截图连续 DPI/缩放检查 |
| 浏览器回归页 | `pnpm test:regression [页面名中的词]`（自带 Vite，用无头 Chrome / Edge 跑 `tests/regression/` 下全部回归页并汇总结果。按每 4 个逻辑核心 1 路、每 6 GB 内存 1 路取较小值并行（最多 6 路，见 `scripts/machine-budget.mjs`）；`--workers=N` 或 `REGRESSION_WORKERS` 可改，并行时失败的页面会单独重跑一次并在结尾列出。带页面名过滤时几十秒内完成） |
| 提交前总检查 | `pnpm check`（类型检查 + 回归页类型检查 + lint + 行数检查 + 单元测试） |
| 并行验证 | `pnpm verify`（并行跑前端检查、浏览器回归、Rust 测试和桌面构建；可指定 `frontend`、`regression`、`native`、`desktop` 中的一项或多项。整套以低于正常的优先级运行；内存不足 32 GB 时几个 Cargo 构建改为依次进行，每个构建的编译进程数按核数和内存取较小值，`CARGO_BUILD_JOBS` 可覆盖） |
| Rust 单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml` |
| 仅生成 release 可执行文件 | `pnpm tauri build --no-bundle`（写到 `src-tauri/target/release`） |
| 完整打包 | `pnpm tauri build` |
| 发布 | `pnpm release`（流程见 `docs/updater.md`） |

如果运行环境禁止派生子进程（例如受限沙箱），`node --test` 需要加 `--test-isolation=none`。此时 `tests/scripts/release-manifest.test.mjs` 仍会因 `spawnSync` 被拦截而失败，这是环境限制，报告时应如实说明。如果 `vite build` 报错无法删除系统临时目录中的 esbuild 文件（Access is denied），可以把 `TEMP` / `TMP` 指向 `node_modules/.cache/` 下的目录后重试。

## 代码规模规则（全局）

单个文件的行数上限（按物理行计）：

| 文件类型 | 上限 |
|---|---|
| `.ts` / `.tsx` / `.mjs` | 400 行 |
| `.css` | 500 行 |
| `.rs` | 800 行，只计生产代码（不含内联测试模块）；内联测试模块上限 150 行，超过时移到同目录的 `tests.rs`，`tests.rs` 不设上限 |
| `.ps1` / `.cmd` | 400 行 |

- **豁免**：`src/i18n/locales/*.ts`、`src/i18n/sections/**/*.ts`、`src/i18n/types.ts`（文案字典），锁文件、二进制资源和生成产物。
- **存量白名单（只减不增）**：重构前已经超限的文件登记在 `scripts/file-size-allowlist.json` 中，并记录当前行数作为上限。白名单内的文件**不得变得更长**；变短后把记录值同步改小；降到上限以下或文件被移走后，必须删除对应条目。只允许调小或删除白名单记录，不得调大或新增。
- `pnpm check:size`（`scripts/check-file-size.mjs`）负责检查以上规则，扫描 `src/`、`src-tauri/src/`、`src-tauri/examples/`、`scripts/`、`tests/`。
- **不往超限文件里加新功能**。新功能写在目标结构的对应位置，再从旧文件中引用。
- 一个文件只承担一个职责。不新建 `helpers.ts`、`common.rs`、`misc.css` 这类没有明确领域的"杂物"文件。

## 对外契约（不得随意变更）

下列标识会被已安装用户的数据、配置或外部程序引用。纯重构提交中**一律不得改变**：

- `localStorage` key（`fly-island-*`，完整清单见 [contracts.md](docs/architecture/contracts.md)）及其存储的数据格式
- Tauri 命令名（即 Rust 函数名）、参数名，以及事件名
- 窗口 label（`main` / `translation` / `settings` / `clipboard`）和 `?window=` 参数值
- 应用标识 `com.flyisland.app`、开机自启注册表值 `Fly Island`、凭据管理器条目、应用数据目录下的文件名（如 `agent-status.json`）
- 更新端点和 `latest.json` 格式

名称契约统一使用新标识；迁移前用户数据由专门迁移模块兼容读取、幂等转换并在成功后清理旧值。变更时必须同步修改前后端，并在提交说明中写明迁移规则。

## 重构约定

适用于所有结构性重构（移动、拆分、改名模块）。Phase 0–6 这一轮已经完成，其记录见 [refactor-plan.md](docs/archive/architecture/refactor-plan.md)。

- **搬迁和改写分开提交。** 一个提交要么只移动或拆分代码（零行为变化），要么只修改行为，不能混在一起。
- 搬迁时不顺手改名、改格式、改逻辑；CSS class 名保持不变，避免视觉回归。
- 每个提交都能独立验证，提交信息使用 `refactor(<范围>): ...` 前缀。"分开提交"约束的是一个提交里不能混杂两类改动，不是要求提交越小越好：同一类改动若属于同一个步骤，放在一个提交里。
- 跨多个提交的大型重构，先在 `docs/architecture/` 写分步计划，按计划顺序推进，完成一步后勾选并更新基线数据。
- 重构提交中不升级依赖、不整仓格式化。引入格式化工具的那个专门提交除外。
- 目录或模块结构变化后，同步更新对应 `AGENTS.md` 中的目录地图和 `docs/architecture/overview.md`（历史迁移对照见 [migration-map.md](docs/archive/architecture/migration-map.md)）。

## 通用开发约定

- 优先复用现有组件、类型、工具函数和 CSS class；不为小改动引入新的抽象层。
- 插件作者署名（`src/features/plugins/native/catalog.ts` 的 `authors`）：只列实际贡献者；只有插件确实包含他人 PR 时才列多位作者。**维护者 flyliu 仅在对这个插件有实际代码 PR（修 bug / 做功能）时才列出；单纯合并、收录、适配上线或同步他人 PR 不算，也不要自动追加。** 新增插件照此声明，别沿用旧的「贡献者 + flyliu」写法。判断时把提交回查到对应 PR 和 PR 作者，不能只看 git 作者显示名。
- 内置功能和插件在收起岛上新增的独立显示项，必须接入「外观 → 岛上的排列」，允许拖动和隐藏。布局适配及兼容要求见 [src/AGENTS.md](src/AGENTS.md)。
- 任何修改岛屿外观的设置都要通过现有预览机制更新屏幕上的真实小岛，包括放在其他功能页里的图标、颜色、尺寸和布局设置。贴边的岛屿应短暂露出，预览结束后恢复原状态。滑块在独立设置窗口中随拖动更新，内嵌设置在不打断操作的时机显示真实预览。验收时覆盖正常显示和贴边状态。
- 前端状态继续用 `localStorage` 持久化，除非需求明确要求迁移到文件、数据库或云同步。
- 新增 Tauri 命令时，同步更新 Rust handler、前端类型化封装和必要的权限配置（细则见子目录规则）。
- 修改窗口大小、定位、透明度、置顶、托盘或注册表逻辑时，要同时考虑折叠态、展开态、贴边收起和托盘隐藏。
- 注释只写在能降低理解成本的地方，用于解释"为什么"，不复述代码。
- 宿主用户可见文案必须支持简中、英文、西班牙文、日文、韩文五语；独立插件 manifest 中英双语，其他语言回英文（见 [i18n.md](docs/i18n.md)）。注意窄窗口下按钮、标签和标题不溢出。
- 避免与任务无关的改动和对生成产物的改动。

## 验证

验证范围必须覆盖改动范围。纯搬迁的重构提交同样需要完整验证。

### PR 合并准则

- **小岛性能不得明显退化。** 涉及启动、常驻路径、窗口动画、媒体、轮询或渲染的改动，要用目标分支作基线，在同一环境和设置下对照验证受影响场景。按影响记录启动耗时、空闲 CPU / 内存、后台唤醒或交互帧时间。可选功能未安装、关闭或不使用时，按需停止其后台任务、请求和渲染。
- **已有功能必须继续可用。** 用已有配置和数据验证受影响的旧用法、默认行为及开关，覆盖适用的折叠、展开、贴边和隐藏状态。对发现的回归补充可重复的验证。
- **以合并后的代码为准。** 解决冲突或补修后按下表重跑相关检查，记录基线、验证场景和结果。发现明显性能退化、旧功能失效或关键场景尚未验证时，先修复并复验再合并。

| 改动范围 | 必须运行 |
|---|---|
| 仅文档 | 无需构建，确认 Markdown 可读 |
| 前端逻辑、样式、依赖或脚本 | `pnpm check` + `pnpm build` |
| Rust、Tauri 命令、窗口、托盘、注册表、Windows API、桌面配置 | `cargo test --manifest-path src-tauri/Cargo.toml` + `pnpm tauri build --no-bundle` |
| 发布相关 | 完整的 `pnpm tauri build` |

- 改动岛屿、消息、设置窗口等界面组件或它们的 `api.ts` 类型时，再运行 `pnpm test:regression`；回归页的 mock 落后于代码时页面会失败，要同步更新。其余界面或窗口行为在风险需要时用 `pnpm tauri dev` 手动检查。
- 跑回归一律用并行：直接运行 `pnpm test:regression`（默认按 CPU 核数和内存决定并行路数），不要用 `--workers=1` 或 `REGRESSION_WORKERS=1` 改成串行。性能页 `shapePerf` 和 4 核 CI 由运行器自动串行，不用手动处理。结尾列出的“单独重跑后才通过”的页面要在结果中如实说明。
- 不得因为构建耗时而跳过必要验证。必要构建失败或受环境阻塞时，必须明确报告原因，不得把未完成的验证描述为已验证。

## Git 与协作

- `main` 的常规合入一律走 PR，须通过 CI 的 `check` 检查后以 squash 方式合并，合并后自动删除分支；管理员绕过保护仅限紧急情况。
- **禁止整树保留一方的合并**：不得使用 `-s ours`、`-X ours/theirs`，也不得用其他命令整树覆盖后标为合并。逐项解决冲突并验证双方应保留的改动，不能把 Git 历史里的「已合并」当作功能已保留的证据。
- 重建或重置版本线前，必须先用 `git log --no-merges <分叉点>..<旧线>` 列出会被丢弃的提交，交老板确认；保留旧线基线，在 PR 描述中记录提交清单、取舍及确认结果，然后按正常 PR 流程合入。
- 发版的版本号只加最后一位（3.5.1 → 3.5.2，到 9 后才进位：3.4.9 → 3.5.0），不自行跳中间位或主版本，除非用户明确指定；细则见 `docs/updater.md`。
- 发版前检查清单：版本号已同步、发布说明已写并经 PR 合入；本地在干净 `main` 上，`git fetch origin` 后 `HEAD` 等于 `origin/main`，该提交的 CI `check` 成功，才运行 `pnpm release`。`pnpm release:plugins` 同样须通过门槛；独立插件源码（包括影响其构建的共享库/SDK）有改动时须先提升该插件版本。完整流程见 [docs/updater.md](docs/updater.md#发布前门槛)。
- Rust 版本固定在 `rust-toolchain.toml`（CI 的 `ci.yml` 写同一个版本，改时一起改），本机和 CI 用同一个编译器，本机 clippy 通过 CI 也会通过。
- 修改前先查看 `git status --short`，不要覆盖用户已有改动。
- 不要使用 `git reset --hard`、`git checkout --` 等破坏性命令，除非用户明确要求。
- 如果工作区已有与当前任务无关的修改，保留它们，只处理本次任务相关的文件。
- 每完成一个**可验证的功能单元**（一个用户可感知的功能、一个完整的修复，或计划中的一个步骤），按改动范围执行必要验证，再主动创建 Git 提交，无需再次确认。不要每改一处就提交一次；同一功能单元内的多处改动合在一个提交里。只提交当前任务相关的文件，在最终说明中给出提交号和验证结果。
- 修补自己尚未推送的提交（漏掉的文案、测试、拼写、小 bug）时，不新开 `fix:` 提交：最近一个提交用 `git commit --amend`，更早的用 `git commit --fixup=<提交号>`，推送前再用 `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <基点>` 合并（非交互，代理可执行）。
- 常规改写历史只限自己创建、未合入 `main` 的提交。远端虽允许强推，但日常只能用于自己的 PR 分支，使用 `--force-with-lease` 防止覆盖他人改动。已合入 `main` 的提交通常不改写，有问题新开修复提交；紧急情况下需强推 `main` 时，必须事先告知老板并遵守上面的重建/重置确认规则。不得删除 `main`。
- 一个功能阶段（例如插件 API 的一期）通常对应 1–5 个提交，而不是十几个。修复提交只用于已推送内容的问题。
- 提交前尽量让改动范围保持聚焦，并在最终说明中列出已验证的命令。

## 文档

- 源码保持项目当前编码风格；中文文档使用 UTF-8。
- README 包含中英文说明，更新时不要破坏现有的双语结构。
- 界面方向的决定记录在 `DESIGN.md`（全局方向）和 `docs/design/<区域>.md`（各区域，改哪块只改那一份）；功能专题文档放在 `docs/`；架构变化更新 `docs/architecture/overview.md`，数据存放位置写进 `data-storage.md`，对外契约（localStorage key、事件、命令、文件格式）写进 `contracts.md`。
