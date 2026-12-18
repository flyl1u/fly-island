---
name: 插件贡献 / Plugin contribution
about: 内置原生或独立下载插件，附真实使用演示 / Contribute a native or downloadable plugin with a real-island demo
---

请先阅读[插件规范 v2](../../docs/plugins/specification.md)及 [Git 与协作规则](../../AGENTS.md#git-与协作)。**带「必填」的项目缺一项就不会审核。** 不要提交账号、密钥或私人数据。
Read the [plugin specification v2](../../docs/plugins/specification.md) and [Git collaboration rules](../../AGENTS.md#git-与协作). **PRs missing a required field are not reviewed.** Never include accounts, secrets or private data.

## 使用演示录屏链接（必填）/ Demo recording URL (required)

<!-- 公开链接（B 站、YouTube、网盘均可）。在真实小岛里录：改造前的样子 → 改造后怎么用 → 主要功能逐一演示。截图或单独程序的演示不能代替。遮住私人消息和账号。
A public link. Record inside the real island: before → how to use it after → each main feature. Screenshots or a standalone demo are not enough. Redact private messages and accounts. -->

## 作者（必填）/ Author (required)

<!-- 逐一列出实际作者的署名与 GitHub 用户名。核对原始 PR、提交和代码差异，不能只看 Git 作者显示名。仅在核实维护者 flyliu 对该插件有实质性代码贡献（新功能、重要修复、安全或架构重写）后才列出他。历史直推和整合提交中由他独立完成的实质改动也计入。单纯合并、收录、适配上线、重审或少量单点小修不自动追加署名。
List each contributor’s display name and GitHub handle. Verify the original PRs, commits and diffs. Credit flyliu only for substantial plugin work such as new features, major fixes, or security or architecture rewrites. Count historical direct pushes and original work in integration commits. Merging, importing, adapting for launch, reviewing again or making minor fixes alone do not qualify. -->

## 联系方式（必填）/ Contact (required)

<!-- 一个公开、能联系到你的渠道 / A public channel where you can be reached -->

## GitHub 链接（必填）/ GitHub links (required)

<!-- 你的 GitHub 主页 + 插件代码所在仓库或分支 / Your GitHub profile + the repository or branch with the plugin -->

## 插件简介（必填）/ Plugin description (required)

<!-- 类型（内置原生 / 独立下载）；名字、一句话介绍；改造原功能或新增能力、接入位置（含设置归属与 AI 卡分区）；装上后用户能感受到什么变化。图标、来源与许可。会显示在插件列表里，请写得通俗。
Type (native/downloadable), name, one-line description, feature and settings/AI card placement, user-visible benefit, icon/source/license. Keep the description plain. -->

## 改动说明（必填）/ What changed (required)

<!-- 改动文件、接入点、新存储/命令、权限及理由、实际联网域名、读写路径与数据/凭据处理；用户主动操作、停用/解除接入/卸载如何回收资源且保留用户数据；上游源码、锁定版本和许可证。
Files, hook points, storage/commands, permissions and rationale, network domains, file paths, data/credential handling, explicit operations and cleanup, pinned upstream and licenses. -->

## 版本与兼容（必填）/ Version and compatibility (required)

<!-- 独立包：受影响 ID、旧版/新版、最低宿主/API、有效构建输入（含共享 SDK/库、依赖与资源）；说明升版和旧配置/包兼容。原生插件随应用发版，不自行改应用版本。
Downloadable: affected IDs, old/new versions, minimum host/API, effective build inputs including shared SDK/libraries, dependencies and resources; version bump and compatibility. Native plugins ship with the app. -->

## 重建或重置版本线（如涉及）/ Rebuild or reset a version line (if applicable)

<!-- 动手前用 `git log --no-merges <分叉点>..<旧线>` 列出会丢弃的提交并交老板确认；这里记录分叉点、旧线、提交清单、取舍及确认结果。没有则写「不适用」。
Before rebuilding/resetting, list the discarded commits using the command above and obtain the owner's confirmation; record the fork point, old line, commit list, decisions and confirmation here. Otherwise say N/A. -->

## 自测结果（必填）/ Self-test results (required)

<!-- pnpm check / pnpm build / pnpm test:regression；宿主 Rust/Tauri 改动再加 cargo test --manifest-path src-tauri/Cargo.toml 和 pnpm tauri build --no-bundle；独立包加相应 Cargo 测试/Clippy、锁定构建与本地 ZIP 真实安装/升版/停用/卸载结果。列出实机环境、失败/断网/旧配置验证及未验证项。
Results of the frontend checks, native tests/build for host changes, and Cargo tests/Clippy/locked build plus real ZIP installation/upgrade/disable/uninstall for downloadable plugins; environment and unverified scenarios. -->

<!-- 按 AGENTS.md 的 PR 合并准则，记录受影响的旧功能及其回归结果。改动涉及小岛性能时，附上目标分支、同环境对比场景和结果。
Follow AGENTS.md. Record the existing behaviors you verified. For performance-sensitive changes, include the target branch and before/after results from the same environment. -->

## 截图与已知问题（可选）/ Screenshots and known issues (optional)

## 自检 / Checklist

- [ ] 无论是改原功能、做新功能还是单独开窗口，都像小岛原生的一样，界面风格和操作习惯一致。/ Whether upgrading a feature, adding one or opening its own window, it feels native, with the island's look and interactions.
- [ ] 新逻辑尽量收拢在独立文件里，接入点已在上面列出；没装插件时原功能不受影响。/ New logic kept in its own files with hook points listed; the island is unchanged without the plugin.
- [ ] 没有改已保存数据的 key / 格式、Tauri 命令名、窗口名。/ No changes to saved data keys/formats, Tauri command names or window labels.
- [ ] 界面用小岛自己的组件和样式；深色 / 浅色、液态 / 磨砂玻璃、窄窗口都看过。/ Island components and styles only; checked dark/light, both glasses and narrow widths.
- [ ] 原生/宿主文案五语；独立清单中英双语、其他语言回英文，动态文案语言明确。/ Native/host strings in five locales; bilingual manifest and clear runtime language strategy.
- [ ] 联网和读写文件都已声明；没有隐藏的采集、遥测或自动更新。/ Network and file access declared; no hidden collection, telemetry or self-updating.
- [ ] 没有提交可执行文件、构建产物、账号数据；没有改应用版本号。/ No binaries, build output or account data; app version unchanged.
- [ ] 未使用 `-s ours`、`-X ours/theirs` 或其他整树取一方的合并方式；只在 `check` 成功后 squash 合入 main。/ No one-sided whole-tree merge; squash-merge into main only after `check` succeeds.
- [ ] 影响独立市场包产物的源码、共享 SDK/库、资源或其他构建输入变化已提升该包版本；未上传或覆盖市场资产。/ Bump each affected package for effective build changes; no contributor-side asset uploads or replacements.

由维护者审核与适配。合并、市场收录和独立发包分别决定；提交不保证立即上线。
Maintainers review and adapt contributions. Merging, listing and independent publishing are separate decisions.
