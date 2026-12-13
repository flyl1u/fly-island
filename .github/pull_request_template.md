请遵守 [Git 与协作规则](../AGENTS.md#git-与协作)。插件贡献请使用[插件 PR 模板](PULL_REQUEST_TEMPLATE/plugin.md)。
Follow the [Git collaboration rules](../AGENTS.md#git-与协作). For plugin contributions, use the [plugin PR template](PULL_REQUEST_TEMPLATE/plugin.md).

## 改动与范围 / Changes and scope

<!-- 改了什么，为什么；涉及的已有功能或对外契约。 / What changed and why; existing features or contracts affected. -->

## 验证结果 / Verification

<!-- 按 AGENTS.md 列出目标分支、实际验证命令、受影响的已有功能、回归结果与未验证项；涉及性能时记录同环境对照结果。 / List the target branch, actual checks, affected existing behaviors, regression results and anything unverified; include same-environment performance comparisons when relevant. -->

- [ ] 仅在 CI `check` 成功后 squash 合入 main。/ Squash-merge into main only after `check` succeeds.
- [ ] 未使用 `-s ours`、`-X ours/theirs` 或其他整树取一方的合并方式，已核对双方应保留的改动。/ No whole-tree one-sided merge; verified changes to retain from both sides.

## 重建或重置版本线 / Rebuild or reset a version line

<!-- 如不涉及，写「不适用」。涉及时，动手前运行 `git log --no-merges <分叉点>..<旧线>`，保留旧线并交老板确认；在这里记录分叉点、旧线、会丢弃的提交清单、取舍与老板确认结果。
If not applicable, say so. Otherwise, before rebuilding/resetting, run the command above, preserve the old line and get the owner's confirmation; record the fork point, old line, discarded commits, decisions and confirmation here. -->

## 发布 / Release（如涉及 / if applicable）

- [ ] 版本号已同步，发布说明已写；变更源码或依赖共享库的独立插件已升版本。/ Versions synchronized, release notes written; bump affected independent plugins including shared-library changes.
- [ ] 合并后从最新、干净且 CI 全绿的 main 运行 `pnpm release` 或 `pnpm release:plugins`，不从 PR 分支发版。/ Publish only from clean, up-to-date main with a successful CI check after merge.
