<div align="center">
  <img src="src-tauri/icons/mark.svg" alt="Fly Island logo" width="96" height="96">

  <h1>fly-island</h1>

  <p>Windows灵动岛：微信、QQ、邮箱消息，多会话 AI Agent 与额度环，音乐播放器、待办、剪贴板、文件中转等常用功能，需要时展开，用完收起。</p>

  <p>
    <a href="https://island.flyliu.org/">在线预览</a>
    ·
    <a href="https://github.com/flyl1u/fly-island/releases/latest">下载 Release</a>
    ·
    <a href="https://github.com/flyl1u/fly-island/issues">反馈 Issue</a>
    ·
    <a href="#用户交流群">用户交流群</a>
    ·
    <a href="README.en.md">English</a> · 中文
  </p>

  <p><a href="CODE_SIGNING_POLICY.md">代码签名策略 / Code signing policy</a></p>

  <p>
    <img alt="Version" src="https://img.shields.io/github/v/release/flyl1u/fly-island?label=version">
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0078D4">
    <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2-24C8DB">
    <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB">
    <img alt="License" src="https://img.shields.io/badge/license-GPL--3.0-blue">
  </p>

  <a href="https://island.flyliu.org/">
    <img src="docs/assets/promo-preview.webp" alt="Fly Island 宣传片：微信、QQ、钉钉、飞书消息与邮件提醒，插件市场，多会话 AI Agent 与八家额度环，天气与双电池插件，岛上审批、文件中转、真实歌词播放与多主题切换" width="860">
  </a>

  <p>如果它帮你少切了几次窗口，欢迎点个 ⭐ <b>Star</b>，让更多人看到它。</p>
</div>


## 这是什么

fly-island 是一款 Windows 优先的灵动岛，一直待在屏幕顶部。微信、QQ 和邮箱消息直接弹到岛上；Claude Code、Codex 等 AI 跑到哪、要不要你审批，一眼就知道；歌词、待办、剪贴板、文件中转和翻译也都收在里面。需要时展开，用完收起，内存占用约 0.2%~0.5%。

不想安装也可以先玩一下：[在线预览](https://island.flyliu.org/)里是真实的岛屿界面配上演示数据，可以直接点。

<details>
<summary><b>为什么做它</b></summary>

工作和学习时，我常常要在一个软件里写待办，开着音乐隔绝噪音，查翻译，反复复制粘贴代码，还得时不时看群聊和好友消息。在这些窗口之间来回切换，既慢又分心。iPhone 的灵动岛把通知、计时、媒体控制收在一个小岛上，于是我想把这些高频功能也收进 Windows 上一个足够轻的地方。

</details>

## 平时它就这么小

不用的时候，它只是屏幕顶部一条小胶囊：正在干活的 AI 任务、未读消息数、音乐律动、笔记本电量。显示哪些、按什么顺序，都能在「外观 → 岛上的排列」里拖动调整。

<p align="center"><img src="docs/assets/screenshots/collapsed.webp" alt="收起时的小岛：AI 任务、未读数、音乐律动、Agent 数量和笔记本电量" width="560"></p>

点一下（或鼠标移上去）就展开成下面这些样子。

## 消息不用切窗口就能看

微信、QQ、邮件的新消息直接弹到岛上，谁发的、说了什么，一眼看完。设了免打扰的群，只在有人 @你 时才提醒。钉钉、飞书、企业微信和 Telegram 可以从插件市场装上。

<p align="center"><img src="docs/assets/screenshots/messages.webp" alt="岛上的微信、钉钉、飞书、企业微信、QQ 和邮箱消息" width="620"></p>

## AI 写代码时，不用一直盯着终端

Claude Code、Codex、Cursor、Kimi Code 等工具的每个会话都会显示在岛上：哪个在跑、哪个做完了、哪个在等你回话。上面一排额度环同时显示各家的剩余额度，Claude、Codex、Kimi、Z Code、Antigravity、DeepSeek、WorkBuddy 和第三方中转站都能放进来，鼠标移上去能看到重置时间。

<p align="center"><img src="docs/assets/screenshots/agents.webp" alt="岛上的 AI 会话列表和各家额度环" width="620"></p>

AI 要执行命令、改文件时，直接在岛上点「允许」或「拒绝」。

<p align="center"><img src="docs/assets/screenshots/approval.webp" alt="在岛上批准 Claude Code 的命令" width="620"></p>

## 听歌看歌词

正在用的播放器都能在岛上控制：封面、进度、切歌，还有同步歌词。收起时也能显示当前那一句。

<p align="center"><img src="docs/assets/screenshots/music.webp" alt="岛上的音乐播放和歌词" width="620"></p>

## 今天要做的事

随手记一条待办，做完打个勾。也能写每日笔记、看日历、给多项任务同时计时，还可以给计划中的任务设提醒。

<p align="center"><img src="docs/assets/screenshots/todo.webp" alt="岛上的待办列表" width="620"></p>

## 复制过的东西都找得回来

复制过的文字、图片、文件都会记下来，可以搜索、收藏、加备注，点一下再复制，也能直接拖到别的程序里。快捷键 `Ctrl+Shift+V`。

<p align="center"><img src="docs/assets/screenshots/clipboard.webp" alt="岛上的剪贴板历史" width="620"></p>

## 拖文件的中转站

把文件拖到岛上先放着，切到别的窗口再拖出去。在两个窗口之间搬文件时特别顺手。

<p align="center"><img src="docs/assets/screenshots/shelf.webp" alt="岛上的文件中转站" width="620"></p>

## 随手翻译

用全局快捷键呼出翻译，中英自动互译，也可以选西班牙语、日语、韩语和英语互译。免密钥服务开箱即用，也能接 DeepSeek、通义千问等大模型。

<p align="center"><img src="docs/assets/screenshots/translation.webp" alt="岛上的快捷翻译" width="620"></p>

## 插件市场

想要更多功能，到「设置 → 插件」按需安装：笔记本电池、时间与天气、下班倒计时、截图标注与文字识别、护眼提醒、日历标记，以及更多消息来源和 AI 工具。不装就不占地方，装上后出现在对应的功能里，随时可以停用。

<p align="center"><img src="docs/assets/screenshots/plugins.webp" alt="设置里的插件市场" width="620"></p>

## 换个样子

三种质感：经典、液态玻璃、磨砂玻璃（玻璃会透出身后的画面），每种都有深色和浅色。大小、颜色、圆角、字体也都能调。界面语言支持简体中文、English、Español、日本語和한국어。

<p align="center"><img src="docs/assets/screenshots/styles-zh.webp" alt="经典、液态玻璃、磨砂玻璃三种质感，各有深色和浅色" width="860"></p>

## 几乎不占资源

一直开着也不用心疼：在一台约 15GB 内存的 Windows 笔记本上，fly-island 只占 0.3% 左右的内存。听歌、装插件时会视情况稍高一些。

<p align="center"><img src="docs/assets/screenshots/memory.webp" alt="任务管理器里 fly-island 的内存占用约 0.3%" width="620"></p>

## 下载安装

1. 到 [Releases](https://github.com/flyl1u/fly-island/releases/latest) 下载 `fly-island_版本号_x64-setup.exe`，双击安装。
2. 小岛出现在屏幕顶部，点一下就能展开。
3. 在设置里打开想用的功能。新版本会自动更新。

<details>
<summary><b>各功能怎么打开？</b></summary>

| 功能 | 怎么开 |
| --- | --- |
| 微信提醒 | 电脑版微信登录着就行。[详细说明](docs/wechat-reminder-compatibility.md) |
| QQ 提醒 | QQ 登录着，并在 QQ 里打开系统通知。[详细说明](docs/qq-notification-compatibility.md) |
| 邮箱 | 在邮箱网页里开启 IMAP、拿到授权码，填到「设置 → 邮箱」。[详细说明](docs/mail.md) |
| AI Agent | 「设置 → Agent」里点安装，然后重开一次终端。[详细说明](docs/agent-status-hooks.md) |
| 翻译 | 默认就能用；想用 DeepSeek、通义千问等大模型，在「设置 → 翻译」填 API 密钥 |
| 插件 | 「设置 → 插件」里点安装，装好后在设置侧栏出现对应的栏目 |

</details>

<details>
<summary><b>我的数据安全吗？</b></summary>

待办、剪贴板、设置都只存在你自己的电脑上。微信和 QQ 消息只在内存里，关掉就没了；邮件只在你点开时才读取正文，不会把邮件标成已读；密码和密钥存放在 Windows 自带的凭据管理器里。

</details>

## 用户交流群

用微信选择一个群扫码加入，聊使用体验、反馈问题。应用里「设置 → 关于」也能找到交流群二维码。

<table align="center">
  <tr>
    <td align="center"><img src="docs/assets/wechat-community.jpg" alt="Fly Island 交流 3 群二维码" width="240"><br>交流 3 群</td>
    <td align="center"><img src="docs/assets/wechat-community-2.jpg" alt="Fly Island 用户交流 2 群二维码" width="240"><br>用户交流 2 群</td>
    <td align="center"><img src="docs/assets/wechat-community-1.jpg" alt="Fly Island 用户交流 1 群二维码" width="240"><br>用户交流 1 群</td>
  </tr>
</table>

<p align="center"><sub>二维码 12 月 15 日前有效，失效了请在 <a href="https://github.com/flyl1u/fly-island/issues">Issue</a> 里说一声。</sub></p>

<details>
<summary><b>参与开发</b></summary>

### 从源码运行

开发环境需要 Windows 10/11、Git、Node.js、pnpm、Rust、Visual Studio C++ Build Tools 和 WebView2 Runtime。

```powershell
git clone https://github.com/flyl1u/fly-island.git
cd fly-island
pnpm install
pnpm tauri dev
```

### 提交代码

提交前按 [AGENTS.md](AGENTS.md) 验证改动，至少运行 `pnpm check`。使用 [PR 模板](.github/pull_request_template.md) 提交，`main` 仅通过 `check` 成功的 PR squash 合并；合并、重建和强推规则见 [Git 与协作](AGENTS.md#git-与协作)，发版见[发布指南](docs/updater.md)。界面改动较大时，可以用 `node scripts/readme-screenshots.mjs` 重新生成 README 截图。

### 开发插件

在本地测试插件后提交 PR，附上演示录屏、作者和联系方式。插件经审核后上线，具体流程见[插件开发规范](docs/plugins/README.md)。

</details>

## 致谢

感谢这些插件贡献者：

- 护眼提醒：[zloghs](https://github.com/zloghs)（[#92](https://github.com/flyl1u/fly-island/pull/92)）
- Telegram：[baiyu0111（云奇）](https://github.com/baiyu0111)（[#134](https://github.com/flyl1u/fly-island/pull/134)）
- CodeBuddy：[yiumanlenong](https://github.com/yiumanlenong)（[#125](https://github.com/flyl1u/fly-island/pull/125)）
- Antigravity：[qorixkk](https://github.com/qorixkk)（[#120](https://github.com/flyl1u/fly-island/pull/120)）
- MiniMax Code：[YTC0408](https://github.com/YTC0408)（[#110](https://github.com/flyl1u/fly-island/pull/110)）
- 设备电量与音频：[Anobod1119](https://github.com/Anobod1119)（[#106](https://github.com/flyl1u/fly-island/pull/106)）、[SeanWang114514](https://github.com/SeanWang114514)（[#180](https://github.com/flyl1u/fly-island/pull/180)）
- 居中时钟：[SeanWang114514](https://github.com/SeanWang114514)（[#143](https://github.com/flyl1u/fly-island/pull/143)）
- 中转站账号余额：[yiumanlenong](https://github.com/yiumanlenong)（[#141](https://github.com/flyl1u/fly-island/pull/141)）
- Apple Music 官方歌词与折叠态歌词改进：[YTC0408](https://github.com/YTC0408)（[#98](https://github.com/flyl1u/fly-island/pull/98)）
- 截图标注、OCR 与贴图：[Philipfanw](https://github.com/Philipfanw)（[#128](https://github.com/flyl1u/fly-island/pull/128)）、[lingwateryang](https://github.com/lingwateryang)（[#150](https://github.com/flyl1u/fly-island/pull/150)）
- 笔记本电池：[QXiaoLingShang](https://github.com/QXiaoLingShang)（[#126](https://github.com/flyl1u/fly-island/pull/126)）
- 下班倒计时：[yiumanlenong](https://github.com/yiumanlenong)、[Miruku-H](https://github.com/Miruku-H)（[#239](https://github.com/flyl1u/fly-island/pull/239)）
- 日历标记：[gyl-coding](https://github.com/gyl-coding)、[yiumanlenong](https://github.com/yiumanlenong)（[#154](https://github.com/flyl1u/fly-island/pull/154)）

感谢 [TixXin](https://github.com/TixXin) 曾为该项目提出的模块化改造建议与 PR，感谢 [ShengLin1001](https://github.com/ShengLin1001) 提供的部分开发灵感。

## Star History

<a href="https://www.star-history.com/?repos=flyl1u%2Ffly-island&type=date&legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=light&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=light&legend=top-left" />
  </picture>
</a>
