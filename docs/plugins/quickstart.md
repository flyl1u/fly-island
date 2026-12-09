# 快速开始 / Quickstart

先看[唯一总规范](specification.md)，特别是两类插件、版号、权限及正式发布规则。本篇只讲本地开发和验证；正式市场已经支持批准的独立包，下面的本地索引、目录加载**仅适用于显式开启开发宿主的构建**。

Windows PowerShell 中操作，Fork/克隆自己的分支，准备 Node、pnpm、根目录 `rust-toolchain.toml` 固定的 Rust、MSVC C++ / Tauri 2 环境。

```powershell
pnpm install --frozen-lockfile
```

## A. 内置原生插件 / Built-in native plugin

1. 阅读 [AGENTS.md](../../AGENTS.md)、[前端规则](../../src/AGENTS.md)、[原生规则](../../src-tauri/AGENTS.md) 和 [设计](design.md)。改造已有功能时改原位置；新逻辑收拢到 `src/features/<领域>/` 及对应 Rust 模块。
2. 在 [catalog.ts](../../src/features/plugins/native/catalog.ts) 登记可选插件及设置归属，使用现有安装/启用门控、组件和状态存储；AI 接入按总规范第 3 节。不要再造一套应用、插件安装器或设置页。
3. 本地 `pnpm dev` 和相应回归页可检查界面；真实原生能力须在隔离测试账户/数据的 Windows 应用中验证。**`pnpm tauri dev` 会停止正在运行的小岛，并可能使用现有数据目录**，不可在正在使用的正式环境直接做隔离验收。
4. 运行第 C 节检查，提交源码与真实小岛录屏。不需要独立市场 ZIP 或修改应用版本号。

## B. 独立下载插件 / Downloadable plugin

### 1. 编译示例并检查协议

普通独立包加入 [plugins/Cargo.toml](../../plugins/Cargo.toml) 的 workspace members，共享 `plugins/Cargo.lock`，不加入宿主 Cargo 依赖。先按原样构建 [example-hello](../../plugins/example-hello/fly-island-plugin.json)：

```powershell
$env:CARGO_TARGET_DIR = Join-Path $PWD 'node_modules/.cache/cargo-target'
cargo build --locked --manifest-path plugins/example-hello/Cargo.toml
cargo test --locked --manifest-path plugins/example-hello/Cargo.toml
```

不启动小岛即可验证 stdin/stdout（无凭据、每行一个 JSON 对象）。预期收到初始化响应、示例数据及动作响应，shutdown 后退出。

```powershell
$rpc = @(
  '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"apiVersion":1,"settings":{"interval":"30"}}}',
  '{"jsonrpc":"2.0","id":1,"method":"action","params":{"id":"hello"}}',
  '{"jsonrpc":"2.0","method":"shutdown","params":{}}'
)
$rpc | & (Join-Path $env:CARGO_TARGET_DIR 'debug/example-hello.exe')
```

复制示例源码到 `plugins/<id>/`，同步 Cargo 包名、manifest 的 id/name/description/runtime.command/version，保留 SDK 的相对依赖 `../sdk`。按[完整清单](specification.md#2-manifest独立下载插件的完整清单) 和 [API 1](api.md) 接入真实数据。测试缺字段、坏数据、过期凭据、有限历史与停用退出；脱敏夹具不包含账号数据。

### 2. 构建可信本地 ZIP

用通用打包脚本按 ID 构建；不传 BaseUrl，索引指向实际本地 ZIP 的 file URI（最小宿主来自 `min-app-version.txt`，没有时使用当前应用版本）。设备电量和无线电量的额外准备见各自源码目录 README。

```powershell
powershell -NoProfile -File scripts/release/build-plugins.ps1 -Ids example-hello -OutputDirectory artifacts/plugins
Join-Path $PWD 'artifacts/plugins/plugins-index.json'
```

这是开发分支的本地构建，不用发布命令、私钥，也不上载。正式 `pnpm release:plugins --no-upload` 同样受 [main/CI 发版门槛](../updater.md#发布前门槛) 约束，不能拿它代替开发打包。

### 3. 仅在隔离开发宿主加载

在个人隔离测试工作区保存 `release-features.json` 原始内容，临时将 **plugins** 设为 true，其他值不动，重新构建前端和原生宿主。开发者模式、环境覆盖或浏览器 mock 本身不能开启 Rust 开发能力。测试后恢复原始内容、确认 diff 无临时开关。

开发构建中，「设置 → 插件 → 开发者模式」可以填写本地 ZIP 索引绝对路径/file URI；另可在启动前提供环境变量，或将有效索引放在**当前开发宿主 exe 同目录**的 `local-plugins/plugins-index.json`（其中 URL 仍须指向实际本地 ZIP，不是把官方索引复制过去）。优先级：

1. `FLY_ISLAND_PLUGINS_INDEX`
2. 开发者模式保存的索引地址
3. exe 旁的现有 local-plugins 索引
4. 官方签名索引

如选中的开发索引读不到或解析失败，记录后回退官方；有效空索引则保持为空。官方目录含回退仍需发行公钥并逐路验签，普通无公钥构建只测试可信本地包。正式版不读这些开发覆盖。

安装示例，再显式启用：在开发者的通用安装入口初装默认关闭，正式市场卡片初装直接启用，更新保持原开关。启用 AI 模块后看 Agent 页示例数据、会话动作及消息；停用应该清空贡献并停止进程。卸载已安装 ZIP 后检查宿主管理的目录及所属凭据；不要动其他插件或用户数据。

**也可加载可信目录**：先把 manifest 与编译的 exe 复制到自己创建的开发目录，再从开发者模式的「本地插件目录」加载。注册就地使用，不复制目录，默认停用（配置恢复除外）；卸载目录插件不删除开发目录，关闭开发者模式会停用这类插件。修改 exe 先停用再替换和启用；改 manifest 先解除注册再加载。不要同时以相同 ID 注册目录与 ZIP。

### 4. 常见排错

| 现象 | 检查 |
| --- | --- |
| 找不到开发者入口 | 正式市场有批准包，但没有开发覆盖；确认隔离开发构建重建了前后端。 |
| 索引不可用 | 本地绝对路径/file URI、实际 ZIP、环境/保存索引优先级；官方索引必须带发行公钥、可验证签名。应用数据目录 `plugin-logs/catalog.log` 有原因，稍后可刷新。 |
| 清单改变后无法启动 | 目录加载需停用、解除注册、重新加载；ZIP 走合法版本更新。 |
| 一直重启或数据清空 | 检查 `plugin-logs/<id>.log`、stdout 是否纯 JSON-RPC、握手版本/超时、快照字段/上限、实际启用状态。poll Err / 省略贡献会清空数据。 |
| 子任务不退出 | 处理 shutdown/EOF、取消后台任务、释放窗口/资源与进程树；按真实安装验证。 |

## C. 自测与提交 / Validate and submit

```powershell
pnpm check
pnpm build
pnpm test:regression
```

Rust / Tauri 宿主改动另需 `cargo test --manifest-path src-tauri/Cargo.toml` 和 `pnpm tauri build --no-bundle`。独立包还需各自的 Cargo build/test/clippy（`--locked` 构建，共享 workspace 锁），真实 ZIP 安装/卸载/升级及启停测试；宿主进程测试先编译 example-hello 到**同一个** CARGO_TARGET_DIR，市场 ZIP 集成测试准备产物后用 `FLY_ISLAND_REQUIRE_PLUGIN_ARTIFACTS` 防止缺包跳过。

阅读[准入与审核](specification.md#7-安全权限和贡献审核)，检查真实小岛、语言、深浅、窄宽度、失败与资源回收，附录屏与测量结果，按[插件 PR 模板](../../.github/PULL_REQUEST_TEMPLATE/plugin.md)提交。只交源码、清单、必要许可、测试与锁文件；不交临时开关、exe、ZIP、target、密钥。维护者负责正式发布，见[发布流程](specification.md#6-本地预览独立发布签名索引及镜像)。

## English summary

Route A: develop optional native functionality in the app's existing structure, register its settings placement and test its disabled/installed states. Route B: use the separate plugin workspace and the API 1 example, build locally with `build-plugins.ps1 -Ids example-hello` and a file-URI index. Use trusted local packages or development directories only in an isolated, explicitly development-enabled build; restore the original flags afterwards. The official catalog (including fallback from a broken development index) requires its embedded-key signature. A valid empty local index remains empty. The production market does not allow local overrides.

Build/test/lint the affected code, run front-end and browser checks, and test real installation, old settings, disabling, failure and uninstall. A browser fixture is not a native acceptance test. `pnpm tauri dev` stops other running islands, so isolate the test environment first. Submit the reviewed source and actual demo using the [PR template](../../.github/PULL_REQUEST_TEMPLATE/plugin.md). The [specification](specification.md) defines the version and release rules.
