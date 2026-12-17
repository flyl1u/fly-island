<div align="center">
  <img src="src-tauri/icons/mark.svg" alt="Fly Island logo" width="96" height="96">

  <h1>fly-island</h1>

  <p>An ultra-lightweight Dynamic Island for Windows: WeChat, QQ and mail messages, multi-session AI agents with quota rings, a music player, to-dos, clipboard history, a file shelf and more. It expands when needed and tucks away when done.</p>

  <p>
    <a href="https://island.flyliu.org/">Live Preview</a>
    ·
    <a href="https://github.com/flyl1u/fly-island/releases/latest">Download Release</a>
    ·
    <a href="https://github.com/flyl1u/fly-island/issues">Report an Issue</a>
    ·
    <a href="#community">Community</a>
    ·
    English · <a href="README.md">中文</a>
  </p>

  <p><a href="CODE_SIGNING_POLICY.md">Code signing policy</a></p>

  <p>
    <img alt="Version" src="https://img.shields.io/github/v/release/flyl1u/fly-island?label=version">
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0078D4">
    <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2-24C8DB">
    <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB">
    <img alt="License" src="https://img.shields.io/badge/license-GPL--3.0-blue">
  </p>

  <a href="https://island.flyliu.org/">
    <img src="docs/assets/promo-preview.webp" alt="Fly Island promo: WeChat, QQ, DingTalk, Feishu and mail alerts, plugin market, multi-session AI agents with eight quota rings, weather and dual battery plugins, on-island approvals, file shelf, music lyrics and theme styles" width="860">
  </a>

  <p><sub>Click to open the live preview and try it without installing (video captions are in Chinese)</sub></p>

  <p>If it saves you a few window switches, a ⭐ <b>Star</b> helps more people find it.</p>
</div>

## What is this?

fly-island is a Windows-first Dynamic Island that lives at the top of your screen. WeChat, QQ and mail messages pop up right on the island. You can see at a glance what Claude Code, Codex and other AI tools are doing and whether they need your approval. Lyrics, to-dos, clipboard history, a file shelf and quick translation live there too. It expands when you need it, tucks away when you are done, and uses about 0.2–0.5% of memory.

Want to try it first? The [live preview](https://island.flyliu.org/) runs the real island interface with demo data, and you can click around.

<details>
<summary><b>Why I built this</b></summary>

While working or studying I keep a to-do list in one app, music in another to block out noise and a translation site in a third. I copy and paste code all day and still get pulled into group chats. Switching between all of them is slow and distracting. The iPhone's Dynamic Island gathers notifications, timers and media controls into one small place, and I wanted the same for these everyday tasks on Windows, in something light enough to keep open all day.

</details>

## Most of the time, it's tiny

When you're not using it, it's just a small pill at the top of the screen: the AI task that's running, unread messages, a music visualizer and your laptop's charge. Choose what shows and in which order by dragging items in the Appearance settings.

<p align="center"><img src="docs/assets/screenshots/collapsed-en.webp" alt="The collapsed island with the running AI task, unread count, music visualizer, agent count and laptop charge" width="560"></p>

Click it (or hover, if you prefer) and it expands into the views below.

## Messages without switching windows

New WeChat, QQ and mail messages pop up on the island: who sent it and what they said, at a glance. Muted group chats only alert you when someone @mentions you. DingTalk, Feishu, WeCom and Telegram are available from the plugin market.

<p align="center"><img src="docs/assets/screenshots/messages-en.webp" alt="WeChat, DingTalk, Feishu, WeCom, QQ and mail messages on the island" width="620"></p>

## Stop babysitting your AI coding tools

Every session from Claude Code, Codex, Cursor, Kimi Code and more shows up on the island: which one is running, which one is done, which one is waiting for you. A row of quota rings shows what's left on each service at once: Claude, Codex, Kimi, Z Code, Antigravity, DeepSeek, WorkBuddy and third-party relays. Hover a ring to see when it resets.

<p align="center"><img src="docs/assets/screenshots/agents-en.webp" alt="AI sessions and quota rings for each service on the island" width="620"></p>

When an agent wants to run a command or edit a file, click Allow or Deny right on the island.

<p align="center"><img src="docs/assets/screenshots/approval-en.webp" alt="Approving a Claude Code command on the island" width="620"></p>

## Music and lyrics

Control whatever player you're using: artwork, progress, skip, plus synced lyrics. The current line can stay visible while the island is collapsed.

<p align="center"><img src="docs/assets/screenshots/music-en.webp" alt="Music player and lyrics on the island" width="620"></p>

## Today's to-dos

Jot down a task, tick it off when done. There's also a daily note, a calendar, timers for several tasks at once and reminders for scheduled tasks.

<p align="center"><img src="docs/assets/screenshots/todo-en.webp" alt="To-do list on the island" width="620"></p>

## Everything you copied, still there

Text, images and files you copy are kept in a history you can search, star and annotate. Click one to copy it again, or drag it straight into another app. Shortcut: `Ctrl+Shift+V`.

<p align="center"><img src="docs/assets/screenshots/clipboard-en.webp" alt="Clipboard history on the island" width="620"></p>

## A shelf for dragging files

Drop files on the island, switch windows, then drag them out where you need them. Handy for moving files between two apps.

<p align="center"><img src="docs/assets/screenshots/shelf-en.webp" alt="File shelf on the island" width="620"></p>

## Quick translation

Open the translator with a global shortcut. It translates between Chinese and English automatically, and between English and Spanish, Japanese or Korean. Keyless services work out of the box, and you can plug in DeepSeek, Qwen and other models.

<p align="center"><img src="docs/assets/screenshots/translation-en.webp" alt="Quick translation on the island" width="620"></p>

## Plugin market

Add what you need from Settings → Plugins: laptop battery, clock and weather, an off-work countdown, screenshot markup with text recognition, eye-care breaks, calendar marks, plus more message sources and AI tools. Plugins you don't install take no space; installed ones appear where they belong and can be switched off anytime.

<p align="center"><img src="docs/assets/screenshots/plugins-en.webp" alt="The plugin market in Settings" width="620"></p>

## Make it yours

Three looks: Classic, Liquid Glass and Frosted Glass (the glass shows what's behind it), each in dark and light. Size, color, corners and font are adjustable too. The interface comes in English, Simplified Chinese, Spanish, Japanese and Korean.

<p align="center"><img src="docs/assets/screenshots/styles-en.webp" alt="Classic, Liquid Glass and Frosted Glass, each in dark and light" width="860"></p>

## Barely there

Keep it open all day: on a Windows laptop with about 15 GB of memory, fly-island uses around 0.3% of it. Playing music or installing plugins can raise that a little.

<p align="center"><img src="docs/assets/screenshots/memory.webp" alt="fly-island using about 0.3% memory in Task Manager" width="620"></p>

## Install

1. Download `fly-island_<version>_x64-setup.exe` from [Releases](https://github.com/flyl1u/fly-island/releases/latest) and run it.
2. The island appears at the top of your screen. Click it to start.
3. Turn on the features you want in Settings. New versions install automatically.

<details>
<summary><b>How do I turn on each feature?</b></summary>

| Feature | How |
| --- | --- |
| WeChat alerts | Just stay signed in to WeChat for PC. [Details](docs/wechat-reminder-compatibility.md) |
| QQ alerts | Stay signed in to QQ and enable system notifications in QQ. [Details](docs/qq-notification-compatibility.md) |
| Mail | Enable IMAP in your mailbox's web settings, get an app password, and enter it in Settings → Mail. [Details](docs/mail.md) |
| AI agents | Click Install in Settings → Agent, then restart your terminal. [Details](docs/agent-status-hooks.md) |
| Translation | Works by default. To use DeepSeek, Qwen, OpenAI and other models, add an API key in Settings → Translation |
| Plugins | Click Install in Settings → Plugins; each installed plugin gets its own page in the settings sidebar |

</details>

<details>
<summary><b>Is my data safe?</b></summary>

To-dos, clipboard history and settings stay on your own computer. WeChat and QQ messages are only kept in memory and are gone when you quit. Mail bodies are only fetched when you open them, and never marked as read. Passwords and keys are stored in Windows Credential Manager.

</details>

## Community

Scan one of the QR codes with WeChat to join a user group (mostly Chinese-speaking). You can also find a community QR code in the app under Settings → About. English feedback is welcome in [Issues](https://github.com/flyl1u/fly-island/issues).

<table align="center">
  <tr>
    <td align="center"><img src="docs/assets/wechat-community.jpg" alt="Fly Island WeChat community group 3 QR code" width="240"><br>Community group 3</td>
    <td align="center"><img src="docs/assets/wechat-community-2.jpg" alt="Fly Island WeChat user group 2 QR code" width="240"><br>User group 2</td>
    <td align="center"><img src="docs/assets/wechat-community-1.jpg" alt="Fly Island WeChat user group 1 QR code" width="240"><br>User group 1</td>
  </tr>
</table>

<p align="center"><sub>The QR codes are valid until December 15. If they have expired, please let us know in an <a href="https://github.com/flyl1u/fly-island/issues">Issue</a>.</sub></p>

<details>
<summary><b>Contributing</b></summary>

### Run from source

You need Windows 10/11, Git, Node.js, pnpm, Rust, Visual Studio C++ Build Tools, and the WebView2 Runtime.

```powershell
git clone https://github.com/flyl1u/fly-island.git
cd fly-island
pnpm install
pnpm tauri dev
```

### Submit changes

Validate the affected scope as required by [AGENTS.md](AGENTS.md), including `pnpm check`. Use the [PR template](.github/pull_request_template.md); PRs to `main` are squash-merged only after the `check` CI job succeeds. See the [Git collaboration rules](AGENTS.md#git-与协作) for merges, rebuilds and force pushes, and the [release guide](docs/updater.md) for publishing. After a large interface change, `node scripts/readme-screenshots.mjs` regenerates the README screenshots.

### Develop a plugin

Test your plugin locally, then open a PR with a demo recording, the author's name, and contact information. Plugins ship after review. See the [plugin development guide](docs/plugins/README.md).

</details>

## Acknowledgments

Thanks to these plugin contributors:

- Eye Care: [zloghs](https://github.com/zloghs) ([#92](https://github.com/flyl1u/fly-island/pull/92))
- Telegram: [baiyu0111 (云奇)](https://github.com/baiyu0111) ([#134](https://github.com/flyl1u/fly-island/pull/134))
- CodeBuddy: [yiumanlenong](https://github.com/yiumanlenong) ([#125](https://github.com/flyl1u/fly-island/pull/125))
- Antigravity: [qorixkk](https://github.com/qorixkk) ([#120](https://github.com/flyl1u/fly-island/pull/120))
- MiniMax Code: [YTC0408](https://github.com/YTC0408) ([#110](https://github.com/flyl1u/fly-island/pull/110))
- Device Battery & Audio: [Anobod1119](https://github.com/Anobod1119) ([#106](https://github.com/flyl1u/fly-island/pull/106)), [SeanWang114514](https://github.com/SeanWang114514) ([#180](https://github.com/flyl1u/fly-island/pull/180))
- Centered clock: [SeanWang114514](https://github.com/SeanWang114514) ([#143](https://github.com/flyl1u/fly-island/pull/143))
- Relay account balances: [yiumanlenong](https://github.com/yiumanlenong) ([#141](https://github.com/flyl1u/fly-island/pull/141))
- Apple Music official lyrics and collapsed lyric improvements: [YTC0408](https://github.com/YTC0408) ([#98](https://github.com/flyl1u/fly-island/pull/98))
- Screenshot annotations, OCR and pinned images: [Philipfanw](https://github.com/Philipfanw) ([#128](https://github.com/flyl1u/fly-island/pull/128)), [lingwateryang](https://github.com/lingwateryang) ([#150](https://github.com/flyl1u/fly-island/pull/150))
- Laptop Battery: [QXiaoLingShang](https://github.com/QXiaoLingShang) ([#126](https://github.com/flyl1u/fly-island/pull/126))
- Off-work Countdown: [yiumanlenong](https://github.com/yiumanlenong), [Miruku-H](https://github.com/Miruku-H) ([#239](https://github.com/flyl1u/fly-island/pull/239))
- Calendar Marks: [gyl-coding](https://github.com/gyl-coding), [yiumanlenong](https://github.com/yiumanlenong) ([#154](https://github.com/flyl1u/fly-island/pull/154))

Thanks to [TixXin](https://github.com/TixXin) for the modularization suggestions and pull request, and to [ShengLin1001](https://github.com/ShengLin1001) for inspiring parts of the project’s development.

## Star History

<a href="https://www.star-history.com/?repos=flyl1u%2Ffly-island&type=date&legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=light&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=flyl1u/fly-island&type=date&theme=light&legend=top-left" />
  </picture>
</a>
