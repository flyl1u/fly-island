# 应用内更新

小岛自己检查新版本，在应用内下载、安装并自动重启。

- **自动更新（默认开启，2026-11-13 起）**：设置 →「关于」→「自动更新」，存在 `fly-island-auto-update`。开启时，主窗口（`features/updater/updaterController.ts`）启动后检查一次，之后每 6 小时检查一次（单个 `setTimeout`，不轮询）；检查或下载失败按 1、5、30 分钟退避重试，三次后回到 6 小时；后台下载失败时不进入 error，仍停在「有新版本」（带失败原因），待办照常出现，点「更新」时重新下载；每次检查前重新读一遍代理。下载好后，待办列表顶部出现「更新到 vX.Y.Z」的待办；小岛处于收起态（含贴边收起、托盘隐藏）且 2 分钟内没有指针或键盘操作时，`useIdleUpdateInstall` 直接调用安装（NSIS passive），装完由安装器重新打开小岛。展开面板、悬停或打字都会重新计时，游戏勿扰期间不自动安装。
- **关闭自动更新**：不再自动检查，也不自动安装。
- **「关于」页的更新组**：无论开关如何都显示当前状态（还没检查、正在检查、已是最新、发现新版本、下载进度、可安装、出错及原因）和「检查更新」按钮；有可安装的版本时多一行「立即安装」。关掉待办页的用户也能从这里更新。（2026-11-12 曾去掉手动检查那一行，2026-11-13 恢复。）
- 删掉更新待办只是不再在待办里提醒，下载好的包保留。下载只在主窗口里进行，独立设置窗口只镜像状态并把操作转给主窗口。
- 新版本时岛上「待办」入口和「更新」按钮各有一个小红点（`updateDot.ts`）。

实现基于 Tauri 2 的 `tauri-plugin-updater`，所有更新包都用 minisign 签名，App 内置公钥校验，签名不符的包不会被安装。

## 更新通道

**测试版（2026-11-18 用户要求恢复，取代 2026-11-11 去掉测试版的决定）**：发布测试版不会推送给任何人。设置 →「关于」→ 更新组里有一行「测试版」：

- 正式版用户点「下载测试版」，查一次 beta 通道；有比当前新的测试版就照常下载，在同一组的「立即安装」安装（自动更新开着时，小岛空闲也会装上）；没有就显示「暂时没有比当前更新的测试版」。
- 正在用测试版（版本号带 `-`）时，这一行变成「正在使用测试版 vX」和「还原到正式版」：查稳定版清单并允许降级（`updater_check` 的 `allowDowngrade`，任何不同的版本都算更新），下载后安装正式版的最新版本。NSIS 的 `allowDowngrades` 保持默认开启，所以能装回旧版本。
- 测试版用户的自动检查和「检查更新」走 beta 通道（清单取不到时退回稳定版），所以会继续收到新的测试版，也会收到更高的正式版。正式版用户的自动检查只看稳定版；他们主动找来的测试版下载好之前，不会被定时检查覆盖。
- 前端逻辑在 `src/features/updater/updateChannel.ts`（目标 `stable` / `beta` / `restore`）和 `updaterController.ts` 的 `switchChannel`。3.0.2 及更早版本存在 `fly-island-update-channel` 里的旧选择仍然不读。

下面是两个通道本身，旧客户端仍在使用：

- **稳定版**读 `plugins.updater.endpoints`，即 `releases/latest/download/latest.json`。GitHub 的 latest 永远不会是 Pre-release，而 beta 版都发成 Pre-release。0.3.0 及更早的客户端没有通道设置，也只读这里。
- **测试版**（在「关于」里要测试版的用户、正在用测试版的客户端，以及 3.0.2 及更早选过测试版的客户端）读同一组镜像下的 `releases/download/beta-channel/latest.json`（由 `src-tauri/src/system/update_channel.rs` 从稳定端点换算），全部取不到时再退回稳定版端点，所以 beta 清单缺失或下载失败时，测试版用户仍能收到正式版。`beta-channel` 是一个固定的 Pre-release，只放这份清单，**不要删除**。
- 每次 `pnpm release`（正式版和 beta 版都算）发布后会刷新 `beta-channel` 上的清单，除非它已经指向更新的版本。所以测试版用户也会收到正式版；从测试版切回稳定版不会降级，要等稳定版追上当前版本才收到更新。

版本号带 `-`（如 `0.3.1-beta.1`）就算 beta：`release.mjs` 会把它发成 Pre-release、不设为 latest，判断与比较在 `scripts/release/channel.mjs`。

## 检查与安装流程

1. 主窗口调用 `updater_check`（按通道选端点，`src-tauri/src/system/update_channel.rs`），按通道和系统代理配置顺序尝试 GitHub 直连和镜像，失败再走后续路线，不再并发测速；下载同样按顺序回退并校验签名。
2. 清单里的 `version` 高于当前版本时，「关于」页显示「发现新版本 vX.Y.Z」，随即在后台下载（`updater_download`），边下边用清单里的 `signature` 校验。
3. 下载好后，点待办或「关于」里的按钮，或自动更新等到小岛空闲，调用 `updater_install` 安装。
4. Windows 走 NSIS 安装模式 `passive`：显示安装进度条，装完由安装器拉起新版本，旧进程自动退出。

检查与下载的进度存在 `src/features/updater/updaterController.ts` 的模块级状态里，设置页关掉或切到别的页面都不会中断，回来还能看到实时百分比。

相关代码：

- `src-tauri/tauri.conf.json`：`plugins.updater`（端点、安装模式）
- `src-tauri/capabilities/default.json`：`updater:default` 权限
- `src/features/updater/updaterController.ts`：检查 / 下载 / 安装状态机，跨页面存活；自动更新的定时检查与退避重试（间隔在 `autoUpdateSchedule.ts`）
- `src/features/updater/useIdleUpdateInstall.ts`：小岛收起且空闲 2 分钟后安装已下载的更新
- `src/features/updater/UpdateSettingsSection.tsx`：「关于」页的自动更新开关、状态、检查更新与立即安装
- `scripts/release/prepare-release-config.mjs`：构建发布包时写入公钥与签名开关
- `scripts/release/make-latest-json.mjs`：根据构建产物生成 `latest.json`
- `scripts/release/release.mjs`：一键构建 + 签名 + 生成清单 + 上传 Release
- `scripts/release/release-gate.mjs`：主程序与插件发布共用的分支、工作区、远端提交与 CI 门槛
- `scripts/release/release-signing.mjs`：优先使用显式环境变量，否则读取本机签名配置并通过 Windows DPAPI 解锁密码

## 网络、代理与镜像

GitHub 的 `github.com` 在国内经常连不上（`api.github.com` 往往还能通），所以检查更新做了两层兜底：

- **多端点**：`tauri.conf.json` 里配了 GitHub 直连和两个公共加速前缀，插件会按顺序尝试，任一成功即返回。面板失败时会显示「原因：…」方便判断是网络问题还是清单缺失。
- **顺序回退选路**：检查更新与下载时不向全部镜像并发测速，而是按顺序逐个尝试——配置了系统代理时优先经代理直连 GitHub，失败后直接回退至加速镜像站，再回退直连。安装包无论从哪里下载都要通过清单里的签名校验，镜像无法替换内容。实现在 `src-tauri/src/system/github_sources.rs`，网易云精准进度插件的下载和插件市场也用它。
- **系统代理**：前端每次检查前调用 `get_updater_proxy`（`src-tauri/src/system/updater.rs`），依次读 `HTTPS_PROXY` / `HTTP_PROXY` 环境变量和 Windows 系统代理（`Internet Settings\ProxyServer`），把结果传给 `check()` / `downloadAndInstall()`。开了 Clash 之类的系统代理时，更新自动走代理；启动后才开关代理，下一次检查也会跟上。按协议分写的代理（`http=a:1;https=a:1;socks=b:2`）取 https、其次 http 那一项；只有 `socks=`（或 `ftp=`）时不用代理直连，而不是拼成 `http://socks=…` 这种无效地址。

清单同时提供 `windows-x86_64-nsis` 与 `windows-x86_64-msi`，客户端按当前安装格式选择对应包；通用 `windows-x86_64` 入口保留为 NSIS 回退。

清单里的下载地址由 `scripts/release/make-latest-json.mjs --base-url` 决定：

```powershell
# 默认：直连 GitHub，海外用户最稳
node scripts/release/make-latest-json.mjs

# 国内分发：安装包也走加速前缀（清单里额外的那两个端点会返回同一份清单）
node scripts/release/make-latest-json.mjs --base-url "https://ghfast.top/https://github.com/<owner>/<repo>/releases/download/v0.2.12"
```

公共加速前缀是第三方服务，可用性不由本项目保证；有条件时换成自己的对象存储或 CDN，把地址填进 `--base-url` 即可，代码无需改动。
镜像或自建分发要改清单地址时，也可以用环境变量 `TAURI_UPDATER_ENDPOINTS`（逗号或换行分隔）在构建时整组替换端点。

## 签名密钥

更新包必须用私钥签名，App 用内置的公钥验证。**私钥不进仓库**，归仓库维护者所有。

`tauri.conf.json` 的 `plugins.updater.pubkey` 在仓库里是空串，发布构建时才由 `prepare-release-config.mjs` 写入公钥，所以本地 `pnpm tauri build`、`pnpm tauri dev` 出来的程序不能应用内更新。维护者也可以把公钥直接写进这个字段（公钥不是秘密），让本地构建也能检查和安装发布的更新。这个字段在插件配置里是必填项（没有默认值），删掉整个键会让应用在启动阶段报 `missing field \`pubkey\`` 并直接退出；改成空串不会影响启动，面板会显示「这里不能应用内更新」并禁用更新入口。别人 fork 本仓库做自己的发布线时，应把它换成自己的公钥或清空。

发布构建仍通过 `TAURI_UPDATER_PUBKEY` 传入公钥，`prepare-release-config.mjs` 会核对它和 `tauri.conf.json` 里的公钥一致，不一致就中止：用别的私钥签名的更新包，已装的 App 都会拒绝安装。

```powershell
# 只需在第一次启用应用内更新前生成一次
pnpm tauri signer generate -w $env:USERPROFILE\.tauri\fly-island.key
```

生成后同目录会有 `fly-island.key`（私钥）和 `fly-island.key.pub`（公钥）：

- 私钥：自己保管，放在密码管理器或发布机器的 `%USERPROFILE%\.tauri\` 下，不要提交、不要外传。
- 公钥：通过 `TAURI_UPDATER_PUBKEY` 或本机发布配置在正式构建时注入；仓库空串保持不变。若本地有非空公钥，发布时还须核对一致。

**私钥一旦丢失，已装上的旧版本就收不到更新**，只能让用户手动重装；换新密钥同样会让旧客户端拒绝新包。所以第一条发布线尽量只生成一次密钥，换机器时把私钥文件拷过去，不要重新生成。

普通 `pnpm tauri build` / dev 按仓库配置没有公钥，不能应用内更新，也不能验证官方插件索引；显式带发行公钥的测试构建才能验证官方渠道（无需私钥）。普通构建不产出签名包，真实发布才需要私钥。可信本地插件预览见[快速开始](plugins/quickstart.md)。

### Windows 本机自动读取

已配置的发布机器运行 `pnpm release` 即可，无需每次复制密钥内容或设置环境变量。本机配置路径为 `%USERPROFILE%\.tauri\fly-island\release.json`，格式如下（路径应为实际绝对路径）：

```json
{
  "schemaVersion": 1,
  "privateKeyPath": "C:\\Users\\<user>\\.tauri\\fly-island\\updater.key",
  "publicKeyPath": "C:\\Users\\<user>\\.tauri\\fly-island\\updater.key.pub",
  "passwordFile": "C:\\Users\\<user>\\.tauri\\fly-island\\password.dpapi"
}
```

私钥本身带密码；`password.dpapi` 是通过 `ConvertFrom-SecureString` 生成的 Windows 当前用户加密密码。密钥目录应只授予维护者账号访问。文件均位于仓库外，不能提交到 Git。可用 `FLY_ISLAND_SIGNING_CONFIG` 指定其他本机配置路径。

更换 Windows 用户或重装系统后，原 DPAPI 密码文件无法解密。恢复时使用受保护备份中的私钥及恢复密码重新创建 DPAPI 密码文件；同一条发布线继续使用原密钥，不重新生成。恢复密码与私钥都属于敏感文件。

显式提供公钥或私钥时，脚本不会混入本机的另一套密钥，CI 仍需完整提供下面三项环境变量。

## 发布前门槛

主程序和独立市场插件共用门槛。版本与发布说明的改动须先经 `check` 成功的 PR squash 合入 `main`（[Git 与协作规则](../AGENTS.md#git-与协作)）。发版必须满足：

- 当前分支是 `main`，工作区干净（含未跟踪文件）。
- 从 `origin` 重新 fetch 后，本地 `HEAD` 与 `origin/main` 的 SHA 完全一致，既不能落后也不能领先。
- GitHub 上该 SHA 的 CI `check` 已完成且结果为 `success`，不是 PR 分支或旧提交的 CI 结果。尚未开始/正在运行、失败或无法查询均禁止发版。

可先运行 `pnpm release --check-only` 或 `pnpm release:plugins --check-only`：只检查上述门槛（需要 GitHub 网络和 `gh` 登录），不读签名配置、不构建或准备插件、不打 tag、不上传。真实发版在构建前强制检查，实际上传前重新核对同一提交，主程序公开草稿前再复核一次。`--no-upload` 只关闭上传，仍须满足门槛；开发分支的非发布型构建请用 `pnpm tauri build` 或[插件本地打包](plugins/quickstart.md)。

仅紧急情况经负责人确认，才可显式使用 `--skip-ci-gate`（两个发布命令均支持，打印醒目警告）；它只跳过 CI 检查，其他门槛不变，不能用于在 PR 分支或过期 main 上发版。正常情况勿用。

## 发布一个可自动更新的版本

1. 三处版本号一起改，保持一致：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`。
   - **版本号只加最后一位**：在上一个版本上把最后一位加 1（3.5.1 → 3.5.2）；最后一位到 9 之后才进到中间位（3.4.9 → 3.5.0）。不管这次改动多大，都不自行跳中间位或主版本，除非用户明确指定版本号。v3.5.2 → v3.6.0 就是违反这条的一次跳号，下一版从 3.6.1 接着走。
2. 写发布说明 `docs/releases/vX.Y.Z.md`，它会成为 `latest.json` 里的 `notes`，同时作为 Release 正文。
3. Windows 发布机器配置一次上述本机凭据即可；其他机器或 CI 设置发布环境变量：

   ```powershell
   $env:TAURI_UPDATER_PUBKEY = Get-Content -Raw $env:USERPROFILE\.tauri\fly-island.key.pub
   $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw $env:USERPROFILE\.tauri\fly-island.key
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
   ```

   私钥设了密码时把真实密码填进 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`；没设密码也必须显式给空字符串，否则构建会停在 "Decrypting updater signing key" 等交互输入。

4. 先将同步后的版本号和发布说明经 PR 合入 `main`，本地同步最新 `main`，等待这一提交的 `check` 成功；确认工作区干净后预检并一键发布：

   ```powershell
   pnpm release --check-only
   pnpm release
   ```

   脚本会依次：

   - 强制通过上述分支、工作区、远端提交和 CI 门槛，再校验三处版本号一致、`docs/releases/vX.Y.Z.md` 存在、签名配置与 `gh` 登录；
   - 生成 `src-tauri/tauri.release.conf.json`（公钥 + `createUpdaterArtifacts`，该文件已被 git 忽略）；
   - `tauri build --config` 出带签名的 NSIS、MSI 安装包与各自 `.sig`；
   - 生成 `latest.json`；
   - 生成两种安装包的 `SHA256SUMS.txt`；
   - 复核门槛与构建时的提交，创建指向该提交的 Release 草稿，上传安装包、`.sig`、`latest.json` 与校验文件；
   - 比较 GitHub 上每个文件的 SHA-256 与本地产物，复核门槛后才公开并设为最新版本；已存在的版本会被拒绝，避免覆盖用户正在下载的更新包。

   只出包不上传用 `pnpm release --no-upload`；安装包走镜像分发用 `pnpm release --base-url "https://..."`。

   设置 `CARGO_TARGET_DIR` 时，构建、清单生成与上传都从该目录的 `release/` 读取产物；未设置时仍使用 `src-tauri/target/release/`。

5. 发布后已装「带更新功能」版本的用户点「检查更新」就能收到。更早的版本（v0.2.11 及以前）没有这段逻辑，需要手动下载安装一次。
6. 发布后检查：

   - 两个通道的清单都是新版本：

     ```powershell
     curl.exe -sL https://github.com/flyl1u/fly-island/releases/latest/download/latest.json
     curl.exe -sL https://github.com/flyl1u/fly-island/releases/download/beta-channel/latest.json
     ```

     正式版两个都应是新版本；beta 版只有第二个是，第一个仍是上一个正式版。

v3.7.1 继续使用上面的本机发布流程。新流程验证完成前保留 `pnpm release`，不要对同一版本同时使用两套流程。

## SignPath 正式发版流程（`pnpm release:signed`）

接入验证中。CI 只做受信任构建、Windows 签名和验收。维护者在干净的 Windows `main` 上签更新包并发布。沿用已发行版本的 `updater.key.pub` 和对应私钥，换钥会让旧版拒绝更新，也会影响官方插件索引。私钥和 DPAPI 口令留在本机，不把上节的 CI 私钥变量带入此流程。

### 一次性配置

1. 在 SignPath 绑定本仓库与 GitHub.com 可信构建，确认允许受保护的版本标签、来源验证、双端 MFA、CI 提交账号和人工审批人。按实际批准的产品名和版本限制配置两份 ZIP，路径从归档根开始，每项恰好一份。内层为 `nsis/fly-island.exe`、`msi/fly-island.exe`、`nsis/uninstall.exe`。外层为 `fly-island_<version>_x64-setup.exe`、`fly-island_<version>_x64_en-US.msi`（预发布的 MSI 也接受 `msiVersion` 的数字版本）。只签这些文件，保留已签内部字节。不要将第三方 DLL、哈希清单或市场插件送签。
2. GitHub Settings → Actions → Variables 配置 `SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_INNER_CONFIG_SLUG`、`SIGNPATH_OUTER_CONFIG_SLUG`、`TAURI_UPDATER_PUBKEY`。建议同时设 `TAURI_UPDATER_PUBKEY_SHA256`，取去 BOM 和首尾空白的原公钥 UTF-8 文本 SHA-256。本机可额外设相同摘要。不要在本机设置 CI 公私钥覆盖变量。
3. 预建 `signpath-test`、`signpath-release` 两个 Environments，仅允许受保护的 `v*` 标签，限制标签创建和改写。各自配置变量 `SIGNPATH_SIGNING_POLICY_SLUG`、`SIGNPATH_EXPECTED_THUMBPRINT`（该策略证书的 40 位十六进制指纹），可另设 `SIGNPATH_EXPECTED_SUBJECT`、`SIGNPATH_EXPECTED_ISSUER` 完整字符串。两轮使用同一策略证书。各环境的 `SIGNPATH_API_TOKEN` Secret 只给对应提交账号。正式策略逐次人工批准。按人员情况加 GitHub reviewer，避免单人维护时禁止唯一审批者自审。证书轮换时先核对新指纹。上述证书约束也可设为本机环境变量供二次核验。

### 每次发布

1. 先在 Actions → Windows release 手动运行默认 `dry-run`。它只在一次性 runner 上使用临时证书演练两遍打包，不产生可信发布包。Tauri 会按安装格式分别改写主程序。第二遍只回填已签文件，若格式标记、卸载器字节或回调集合变化则停下排查，不跳过比对。
2. 按[发布前门槛](#发布前门槛)合入版本及说明。`docs/releases/v<version>.md` 的下载区附绝对链接 [Code signing policy](https://github.com/flyl1u/fly-island/blob/main/CODE_SIGNING_POLICY.md)。最新 main 的 push CI 成功后，由维护者为同一提交推送受保护的 `v<version>` 标签。至公开前暂停 main 合入，禁止移动已用标签。
3. 在该标签上手动 `workflow_dispatch` 选择 `test`，核对来源及两轮结果。仅测试模式可在显式授权、签名证书指纹精确匹配且证书当前有效时，接受 WinVerifyTrust 返回 `CERT_E_UNTRUSTEDROOT`（`0x800B0109`）且证书链唯一错误为未受信任测试根的签名。测试工件标记 test-only，留存 7 天，永不上传 Release。再对同一标签新开 `release` 运行（用户可下载的 beta 也选 release）。维护者在 SignPath 先审批三项内层，再审批两个外层。每轮等待 3600 秒，超时先按运行摘要或 SignPath 后台核对原请求，处理完旧请求再新开运行，不使用 Re-run。CI 在独立 runner 上安装 NSIS、管理解包 MSI，并逐一核对签名与内层哈希。中间工件保留 2 天，可能对读者可见。
4. 正式运行成功后 14 天内，在本机执行 `pnpm release:signed --from-run <run-id> --draft-only`。脚本核验来源、归档、签名和版本后才解锁本机更新密钥，给最终两包绑定原应用版本签名并验签。只创建草稿，六件资产的验收记录保存在 `%USERPROFILE%\.tauri\fly-island\release-receipts\`。保留这份记录，丢失或资产变化会阻断公开。
5. 检查草稿、签名和安装结果，再在同一机器执行 `pnpm release:signed --publish-draft <release-id> --from-run <run-id>`。复验后公开并同步 beta-channel。若公开后 beta 同步报错，先核对现有清单，再用已公开版本的清单单独修复，不能重发同版本或覆盖更高版本。用旧版 NSIS 和 MSI 两套安装分别验证应用内升级、安装格式和插件索引。独立插件仍走原流程。

## 撤回有问题的版本

已经装上的版本没法从远处卸载，能做的是让还没更新的人不再收到它，再尽快发一个修好的版本。客户端自动检查只会升级、不会降级，所以"退回上一版"对已更新的人无效，修复只能靠更高的版本号（测试版用户可以在「关于」里手动还原到正式版）。

**测试版（beta）有问题**：把 beta 通道的清单换回上一个好的版本。

```powershell
$repo = "flyl1u/fly-island"
# 取上一个好版本 Release 里的 latest.json，覆盖到 beta-channel 上
gh release download v0.3.1-beta.2 --repo $repo --pattern latest.json --dir $env:TEMP\rollback --clobber
gh release upload beta-channel "$env:TEMP\rollback\latest.json" --repo $repo --clobber
```

有问题的那个 Release 可以留着（已经在下载的人不会中途 404），也可以在说明里标注"请勿安装"。之后发下一个 beta（比如 `-beta.4`）修复，`pnpm release` 会再刷新 beta 通道。

**正式版有问题**：把 GitHub 的 Latest 指回上一个好版本，稳定版用户检查更新就会拿到它的清单（版本不比自己新，所以不会再提示）。

```powershell
gh release edit v0.3.0 --repo flyl1u/fly-island --latest
gh release edit v0.3.2 --repo flyl1u/fly-island --prerelease --latest=false   # 有问题的那个
```

把有问题的版本改成 Pre-release，是为了它不会被 GitHub 重新当成 Latest。修好后照常 `pnpm release` 一个更高的版本，它会重新成为 Latest。

**不要做的事**：不要删除已发布 Release 里的安装包或换成别的文件（正在下载的人会校验失败，签名也对不上）；不要删除 `beta-channel` 这个 Release，它是 beta 通道唯一的清单位置。

## 常见问题

- **构建提示缺少私钥**：只有发布构建需要签名。普通 `pnpm tauri build` 不会产出签名包，也不会要求私钥；要出正式包请走 `pnpm release` 并配好环境变量。
- **面板显示「这里不能应用内更新」**：浏览器预览页，或 `tauri.conf.json` 的公钥被清空的构建。更新入口会显示不可用提示并禁用。
- **点了检查提示失败**：面板会显示「原因：…」。`Could not fetch a valid release JSON from the remote` 表示三个端点都没拿到清单——最常见是这次 Release 没上传 `latest.json`，其次是本机到 GitHub 和镜像都不通；带 `error sending request` 字样的是网络或代理问题。
- **一直显示已是最新版本**：确认 release 里的 `latest.json` 的 `version` 高于客户端版本；同一版本号重发不会触发更新。
- **提示签名校验失败**：`latest.json` 里的 `signature` 必须来自本次安装包的 `.sig` 文件，且签名私钥与构建时注入的公钥配对。
- **发布后短时间内检查不到**：`releases/latest/download/` 走 CDN，通常几分钟内生效。
- **只想手动下载安装包**：直接访问 [GitHub Releases](https://github.com/flyl1u/fly-island/releases/latest)；设置 →「关于」里的「检查更新」用于应用内检查、下载和安装。
- **不想自动安装**：在「关于」里关掉「自动更新」，之后只在点「检查更新」时检查，下载好后点「立即安装」或待办里的按钮安装。

## 可下载功能插件

独立插件的版本纪律、市场状态、清单、安全与准入以 [插件规范 v2](plugins/specification.md) 为准；以下是维护者执行入口。

应用发布 `pnpm release` 不构建或上传插件，不改 `latest.json` 的格式或更新端点。插件使用独立的 `plugins-channel` 预发布，创建时设为非 latest；不要把它转为正式版本或标为 latest。旧宿主按自身批准名单、协议与最低版本维护兼容。

1. 收录时先改 `plugins/market-packages.json`；已收录插件源码有改动，或资源、共享库/SDK 等构建依赖发生影响发布产物的变化时，必须先提升受影响插件的 manifest 版本，同步其 Cargo 版本、锁文件和来源记录（适用时），并写明发布变更。不需要改应用版本。市场索引最低宿主默认 `3.3.0`；插件如果需要更新的宿主 API，可在其目录下增加 `min-app-version.txt`。
2. 将上述变更经 `check` 成功的 PR squash 合入 `main`，在最新、干净且 CI 全绿的 `main` 上运行 `pnpm release:plugins --check-only`。再用 `pnpm release:plugins --no-upload` 构建市场 ZIP、生成索引、核对文件大小和 SHA-256、打印资产清单，不上传。验证安装链路后，由维护者运行 `pnpm release:plugins`；构建后仍要复核同一提交的门槛。`--prepared` 仅复用已准备的无线设备读取器缓存，不跳过发版门槛。
3. 脚本只上传新版本 ZIP，校验远端 ZIP 再更新 `plugins-index.json`，下载并核对远端索引，然后用更新包的同一把私钥签名索引（`tauri signer sign`），上传并核对 `plugins-index.json.sig`。已存在的同名 ZIP 不覆盖：能用上一份索引验证的原样保留，不能验证则中止。不要同时运行两次发布，不要清理仍可能被缓存索引引用的 ZIP。GitHub 替换索引期间可能短暂不可达，稍后重试。
   插件 ZIP 可以经镜像下载（校验已验签索引里的 SHA-256 和大小）。官方索引无论经镜像、代理还是 GitHub 直连，都必须用应用内置的更新公钥验证同一路线获取的 `.sig` 才能采用（`src-tauri/src/plugin_host/index_signature.rs`）。镜像下载均失败或镜像索引验签失败时回退直连重新获取并验签；直连索引缺签名、签名错误或构建缺公钥时拒绝加载。当前没有已验证索引缓存，失败显示目录不可达，稍后重试。发布插件仍使用同一签名私钥。
4. 下一个应用版本带上新市场清单；已收录插件可以单独维护，不必同步发应用。单独本地构建见 [插件快速开始](plugins/quickstart.md)；开发索引读/解析失败回退官方时仍需每路验签，正式宿主不接受本地覆盖。
