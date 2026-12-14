# AI 工具接入与状态钩子 / AI Agent status hooks

Fly Island can mirror Codex and Claude Code task activity on the collapsed island status light. The hooks are optional for local session titles/lists, but provide lifecycle, waiting information and the island approval integration:

- running task: blue
- completed, idle, or no task: green
- waiting for user: red; failed or stale (a running marker older than 10 minutes without a stop event): attention/yellow

Do not use process or CPU detection for this integration. Codex and Claude Code can stay alive while idle, and Claude Code may run inside a VSCode terminal. The reliable path is to wire into lifecycle hooks.

## User Setup

For release users and source builds, use the in-app installer:

1. Open Fly Island.
2. Expand the island and open Settings.
3. Open **AI 工具 / AI Tools**. In the Claude Code or Codex card's Connection section, click **安装/修复 / Install/Repair** (shared installer for both; the global hook summary also links to the affected card). Enable the corresponding source first if its card is closed/disabled.
4. Restart Codex and any VSCode terminal running Claude Code.
5. For Codex, review and trust the new hooks when Codex prompts you, or use `/hooks`.

The installer writes the hook scripts to the current user's app data directory:

```text
%APPDATA%\com.flyisland.app\
```

It then updates:

```text
%USERPROFILE%\.codex\config.toml
%USERPROFILE%\.claude\settings.json
```

The operation is repeatable. Running **安装/修复** again rewrites fly-island's managed hooks to the current app-data script path and removes older fly-island hook entries that referenced development paths such as `D:\Fly Island\scripts`. fly-island hooks under events it no longer writes are removed too, and an event left with no hooks is dropped.

While the approval endpoint runs (approving on the island), Claude Code also gets the approval hooks: an HTTP `PermissionRequest` hook, a `PreToolUse` hook for `AskUserQuestion`, and an activity hook on `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`, `Stop`, `SubagentStop` and `UserPromptSubmit`. The activity hook runs `curl.exe` (part of Windows 10 and 11) in the background (`"async": true`) to post the hook's input to `/claude/activity`; it never delays Claude Code, and with the island closed it gives up after a second. It lets the island close a card whose request was already answered in the terminal (docs/archive/architecture/agent-island-interaction.md, 第 2 条). Installs from before 2026-11-07 lack it and show as needing repair.

## Runtime Contract

Prompt submission uses a fast marker file instead of PowerShell JSON work:

```text
agent-codex-running.flag
agent-claudeCode-running.flag
```

fly-island polls these marker files every 200ms. If either marker exists and is fresh, the island turns blue. If a marker is still present after 10 minutes, fly-island treats it as stale and turns the island yellow instead of leaving the user waiting on a permanent blue light.

When the turn finishes, `fly-island-agent-status.ps1` removes the marker and writes `agent-status.json`; the marker/status file reflects hook activity, not an independent live session list. The collapsed title/count uses actual running or waiting sessions per [Agent design](design/agent.md).

`agent-status.json` uses this shape:

```json
{
  "codex": {
    "phase": "running",
    "taskId": "optional-id",
    "updatedAt": 1783584000000
  },
  "claudeCode": {
    "phase": "completed",
    "taskId": "optional-id",
    "updatedAt": 1783584000000
  },
  "updatedAt": 1783584000000
}
```

`phase === "running"` turns the light blue. `phase === "failed"` turns the light yellow. Missing files, invalid JSON, missing fields, unknown phases, `idle`, and `completed` are treated as green states. A derived `stale` phase is returned by the app when a running marker remains for more than 10 minutes without a later status update.

## Sessions, Titles and Waiting

Session titles and the island's Agent page do not depend on hooks: `list_agent_sessions` reads the Claude Code transcripts (`~/.claude/projects/*/*.jsonl`) and the Codex rollouts (`~/.codex/sessions/`) of the last two hours directly. Titles come from Claude Code's `ai-title` records or the Codex `thread_name` in `~/.codex/session_index.jsonl`, else the first typed prompt, else the project folder. Earlier versions copied the prompt-submit hook input (`capture`, `agent-*-hook-input.json`) for this; that copy held the whole prompt and is gone. Install/Repair deletes leftover copies, and the script ignores the `capture` argument older installs still pass.

Claude desktop app chats (the "local agent" side, not the Code tab) are listed too, without hooks: `agent_status/claude_desktop_sessions.rs` reads `local-agent-mode-sessions\<space>\<profile>\local_<short>-<uuid>.json` (title, selected folders, `lastActivityAt`) and the chat's standard Claude Code transcript at `<short>\.claude\projects\session\<cliSessionId>.jsonl`, parsed by the same tail reader. Data folders: `%LOCALAPPDATA%\Claude-3p` (this build's `--user-data-dir`), `%APPDATA%\Claude`, `%APPDATA%\Claude-3p`, `%LOCALAPPDATA%\Claude-Data\*` and the Store build's virtualized folders. Archived chats are left out.

Waiting is told by hooks that save their input: Claude Code's `PermissionRequest` (fires before every permission prompt) and `Notification` (matcher `permission_prompt|elicitation_dialog|agent_needs_input`), and Codex's `PermissionRequest`. Claude Code's `PreCompact` and `PostCompact` save their input the same way: from one to the other the session is compacting its context, which writes nothing to the transcript for up to a couple of minutes, so the Agent page says "Compacting context" and keeps it running (taken as over after 10 minutes in case `PostCompact` never comes). The waiting hooks:

```text
fly-island-agent-running.cmd claudeCode notification
fly-island-agent-running.cmd codex notification
```

With `notification`, the script copies the hook's stdin JSON (session id, the event or notification type, the tool name or a short message such as "Claude needs your permission to use Bash"; no prompt) to `agent-<provider>-notification.json` (temp file, then moved) and leaves the running marker alone. It prints nothing, so a `PermissionRequest` hook makes no decision and the normal approval prompt follows. A session is listed as `waiting` while its transcript (or Codex rollout) has not changed since then (2 s slack): answering the prompt runs the tool and the transcript grows. A waiting session never turns stale. `idle_prompt` is not counted: it comes after the turn ended. Clearing an agent's status deletes its saved notification.

**Session records.** `SessionStart` and `SessionEnd` (both agents) run `fly-island-agent-session.ps1 <provider> start|end`. The start writes `agent-sessions/<session id>.json`: the source (`startup`, `resume`, `clear`, `compact`, `fork`), the folder, the agent's process id and start time (the nearest ancestor of the hook named `claude.exe` / `codex.exe` / `node.exe`, looked up through WMI), `ORCA_TERMINAL_HANDLE`, `WT_SESSION` and `TERM_PROGRAM`. The end adds `endedAt` and the reason (`clear`, `resume`, `logout`, `prompt_input_exit`, `other`). It prints nothing, never fails the hook, only accepts session ids made of letters, digits, `-` and `_`, and deletes records older than 7 days. The process lookup takes about a second, so Claude Code runs the start hook with `async: true` (in the background). Codex hooks cannot run in the background yet, so a Codex session's first turn waits for it once. These records come from documented hooks and are preferred over Claude Code's undocumented `~/.claude/sessions` registry (`session_records.rs`). After `/clear` or `/resume` the process carries on under a new id, so the old record still leads to it. Codex reviews new hooks before running them: after Install/Repair, trust them with `/hooks`.

The settings page reads `get_agent_hooks_state` on opening and after **Install/Repair**. It compares what the installer would write: `current`, `outdated` or `notInstalled` for each agent plus whether the app-data scripts differ. The global Display group summarizes both; corresponding Connection rows show status, warning, progress and result. Nothing is changed until the user clicks Repair. Failed or stale status can be cleared on that tool card. See [Agent design](design/agent.md).

**Bringing the window forward**: Windows refuses to activate another app's window unless the island got the last input, so the island attaches to the foreground thread's input first (`win32::window::force_foreground`). If Windows still keeps the window behind, its taskbar button flashes and the click counts as found. **Diagnosing**: each click appends one line to `agent-focus.log` in the app data folder (`%APPDATA%\com.flyisland.app`), naming each step and its result (for example `process=registry(5), tab=process, window=orca | focused`), without window titles or conversation text; ask for it when someone reports "没找到对应的窗口". An ended session that was never seen running by an island with this version cannot be traced and says so ("会话可能已经关掉了").

## Session Source

Each session on the Agent page identifies its host when known. Current settings keep `agentHostDisplay` at the compatibility default (icon); the host name can be read from the hover/accessibility label. The old icon/name/hidden selector is no longer a setting.

- **Claude Code**: `list_agent_sessions` finds each running session's process the same way window switching does (below) and takes the executable of the nearest ancestor with a window, skipping Explorer and other shell hosts (`agent_status/session_host.rs`). Known executables get a product name (Orca, Windows Terminal, VS Code, Cursor, ...); others show their file name. A host found once is remembered while the island runs, so a session keeps its source after it ends; sessions that ended before the island started have none. Windows are only enumerated when a running session has no known host yet.
- **Codex**: the `originator` of the rollout's `session_meta` ("Codex Desktop", `codex_cli_rs`, `codex_vscode`) gives Codex, Codex CLI or VS Code, without an executable.
- **Icons**: `get_agent_host_icon(path)` extracts the executable's large icon (`win32/icon.rs`) and returns a PNG data URL, cached per path. It only reads existing absolute `.exe` files. A host without an executable or icon gets a generic terminal, editor or app icon.

## Session List Settings

**Settings → AI Tools → Display** has only three shared list preferences: visible rows (2–5, default 2), sort (recent activity by default, or status/first seen), and grouping (computer/project/none; new profiles start ungrouped). The per-tool header controls its original source; quota selections are independent for built-in sources. `agentSessionHours` stays at 2 hours, `agentHideFinished` false, `agentHostDisplay` icon, `agentShowElapsed` false and `agentShowModel` true. These legacy fields are no longer directly adjustable. Only the actual user settings are normalized; see [defaults](../src/features/appearance/settingsDefaults.ts) and [normalization](../src/features/appearance/normalizeAgentSettings.ts).

**Turn identity** uses real prompt/start times (`turnStartedAt`), also used for display/announcement deduplication. Elapsed-duration rendering remains a code capability but is off by default and no longer a user setting. When a hooked turn ends, `fly-island-agent-status.ps1` removes the running marker and writes the status; for a very short turn it keeps a temporary hold marker to allow about 800ms of running indication. The native readers retain earlier turn metadata when a long turn pushes its prompt out of the display tail; Codex additionally tracks complete turn boundaries incrementally.

**Sessions that never say they ended.** A session quit mid-turn is listed as finished when its SessionStart record says so (SessionEnd ran, or the recorded process is gone). A Claude Code session the hooks did not record falls back on Claude Code's own registry (`~/.claude/sessions/<pid>.json`): once its file has been quiet for 30 seconds and its id is not among the live registered processes, it counts as finished. Sessions closed in the VS Code extensions often skip SessionEnd (Codex runs it only after the conversation has been idle for 30 minutes), a session that has ended stays listed as finished until it leaves the time window, and the Agent page also lets the user archive a row by hand: a faint archive button right of the provider icon is always present and becomes clearer on hover; the row slides out and folds away, and a "已归档 · 撤销" pill floats at the list's bottom left for 5 seconds (undo unfolds the row back). Archiving only hides the session (`fly-island-agent-hidden-sessions` in localStorage), from the list, the running count and the collapsed island; nothing is deleted, and a removed session that writes to its file again comes back.

**Waiting on you, looked at.** A session waiting on the user (an approval, a question, a turn that ended asking) or failed stops asking once the user has looked at it, the same way as below: it leaves the session ring's count, its dot goes grey and no reminder follows, while its row still says what it waits for (roadmap B15, docs/archive/architecture/agent-session-states.md).

**Finished but not looked at.** A session whose turn completed or failed stays bright until the user clicks it or its window comes to the front. While unseen sessions exist, the island asks `agent_sessions_in_front` every two seconds; the source's focus rules decide which session is seen, not Explorer or arbitrary foreground programs. Identity uses the provider/session and real turn time (waiting uses last activity). `fly-island-agent-seen-turns` stores the latest seen identities (bounded to 300), so restart does not ask again. Older completions count as seen unless still asking the user. See [state rules](design/agent.md).

**Permission mode and subagents** (`session_mode.rs`, `permissionMode` and `subagents` in each summary). Claude Code writes `permissionMode` on each typed prompt (`bypassPermissions`, `auto`, `acceptEdits`, `plan`, `default`); the newest one in the tail is used, and the one found earlier is kept when a long turn pushes the prompt out. Codex's `turn_context` gives `approval_policy` and `sandbox_policy`: `never` with `danger-full-access` counts as bypass, `never` otherwise as auto. A session in progress gets a badge for any mode but the default ("跳过确认" in orange, "自动", "自动改文件", "计划"). Subagents are the `Agent` (formerly `Task`) calls of the current turn with no `tool_result` yet, shown as "2 个子 Agent" while the turn runs; a subagent started in the background answers at once, so it is not counted. Compacting the context is not in the transcript until it is done, so it is not shown; it needs the `PreCompact` / `PostCompact` hooks.

## Switching to a Session's Window

Clicking a session on the Agent page calls `focus_agent_window` (`provider`, `cwd`, `title`, and the optional `sessionId`). It tries, in order:

0. **The session's SessionStart record** (above): its process if it still runs with the recorded start time, and its Orca tab. Works for Claude Code and Codex.
1. **What was seen of the session before** (`agent-sessions-seen.json` in the app data folder, `session_memory.rs`). Every time the session list is read, each running Claude Code session not seen yet is recorded with its process id and start time, its host program and its Orca terminal, and kept for two days. `/clear` and `/resume` give a session a new id while its process and tab carry on, and an ended session leaves Claude Code's registry, so this is how such a session still finds its window: the remembered process is followed if it still runs with the same start time, else the remembered program's window is preferred.
2. **The session's own process, from Claude Code's registry.** Claude Code records each running session in `~/.claude/sessions/<pid>.json` (`pid`, `sessionId`, `procStart`). The recorded start time must match the live process, so a reused process id is ignored. From that process the island walks up the parent chain (`claude` → `pwsh` → terminal or editor) and focuses the nearest ancestor's window, skipping Explorer and other shell hosts. When that process owns several windows (an editor with several folders open), the folder or title picks one. This works in any terminal or editor, including ones whose window title says nothing about the session.
2b. **Codex without a record.** Codex keeps no registry, and its hooks may never have run (not trusted yet with `/hooks`, or run inside the desktop app's sandbox), which used to leave every Codex click at `process=unknown` and "没找到对应的窗口". Two fallbacks (`codex_process.rs`): the only running `codex.exe` whose working folder (read from the process parameters, `win32/process_env.rs`) is the session's folder is taken as the session's process (`process=codex-folder`; two Codex CLIs in one folder are never guessed between); and a session whose rollout says it started in the desktop app (`originator` "Codex Desktop") prefers the app's window. The desktop app's executable is `ChatGPT.exe` since it moved into the ChatGPT package (still `OpenAI.Codex`); `Codex.exe` is still recognised for older installs.
3. **Orca's window**, when the session's Orca terminal is known (below) but its process is gone.
4. **Orca's list**, when no process is known and Orca is open: `orca terminal list --json`, using a tab only when exactly one live tab of that agent has the session's title (Orca shows the title Claude Code sets; a title the island cut short matches the start of the tab title), or, for Codex, when it is the only Codex tab in the session's folder.
When a session's parent chain breaks before its terminal (Git Bash's fork and exec, as when Happy starts the session, leaves a parent that has already exited), its host comes from the environment it inherited (`session_host.rs`): `TERM_PROGRAM` names the innermost terminal (`WezTerm` with `WEZTERM_EXECUTABLE`, `vscode` with `VSCODE_GIT_ASKPASS_NODE`, `mintty` for Git Bash), else `WT_SESSION` means Windows Terminal. That host gives the session its icon and is the program preferred in step 1.
5. **Title and folder matching**: editors whose title names the folder (markers such as "●", "(Workspace)" and "[Administrator]" are ignored, and a folder above the session's, such as the repository of a worktree, also counts), terminals whose title is the session title, then the Codex app (`ChatGPT.exe` or `Codex.exe`).

**Orca** runs many terminals in one window titled "Orca". After its window comes to the front, the island also runs `orca terminal switch --terminal <handle>` with the CLI shipped next to Orca (`<Orca.exe folder>\resources\bin\orca.exe`). The CLI is started without a console and not waited for, because it takes a few seconds to reach Orca. The handle comes from the session record above. Installs from before it ran `fly-island-agent-running.cmd claudeCode session` from SessionStart instead, which saved the hook input as `agent-terminals/<handle>.json` inside Orca; those files are still read (only `term_<hex and ->` names, deleted after 7 days). The handle is looked up in this order: (1) for a **running** Claude Code session, its own process's `ORCA_TERMINAL_HANDLE`, read from the process environment (`win32/process_env.rs`; Windows has no API for another process's environment, so it reads the PEB's process parameters, and anything that does not read back cleanly is ignored). This needs no hook and finds sessions opened before the hook was installed; (2) the session record, then the older `agent-terminals` record, which still cover sessions that have ended while their tab stays open; (3) for **Codex**, which has neither, `orca terminal list --json` (about a second; given up after 6 s): only when exactly one live terminal runs Codex in the session's folder is it used, so the island never guesses between several. Split panes in one Orca tab may share the tab: `terminal switch` brings the tab forward.
**Windows Terminal** keeps every tab of a window in one window, and has no command to switch to a tab by session ([microsoft/terminal#19783](https://github.com/microsoft/terminal/issues/19783)). After a Windows Terminal window comes to the front, the island reads the names of its tabs through UI Automation (`win32/uia_tabs.rs`, each call given up after 1 s) and selects the tab whose title is the session title, the title Claude Code sets, with the glyph in front ignored. A title the island cut short matches a tab title that starts with it. Only a tab that alone carries the title is selected, so the island never guesses between two tabs with the same title. When the tab is in another window of the same Windows Terminal process, that window is brought forward instead. The log notes `wt-tab=selected` or `wt-tab=none`; with `none` only the window is brought forward. Codex does not set the tab title, so when no tab carries the session title, the only tab whose title contains the session's folder name (3 characters or more) is selected instead, which catches shell prompts that show the folder.

**Opening the conversation itself** (`conversation_link.rs`). Once the window is found, apps that can open one conversation by link are given it, so the click lands on the session and not only on the app. The log notes `conversation=sent` or `failed`.

| Window found | Link | Needs |
|---|---|---|
| Claude desktop (`claude.exe`, the Code tab) | `claude://code/continue?session=local_<id>` | The app takes only its own id: the `local_<id>.json` under `claude-code-sessions/<account>/<org>/` whose `cliSessionId` (or `lastAssistantCliSessionId`) is the session id, in `%APPDATA%\Claude`, the Store build's `%LOCALAPPDATA%\Claude-Data\<package>`, or `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude`. Not archived. The app ignores the link when signed out or when deep links are turned off by policy. |
| Codex desktop app (`ChatGPT.exe` / `Codex.exe`) | `codex://threads/<thread id>` | The thread id is the rollout's session id; the same link the app's own "Copy link" gives. |
| VS Code family, Claude Code's extension | `<scheme>://anthropic.claude-code/open?session=<id>` | The transcript's newest `entrypoint` is `claude-vscode`, and `anthropic.claude-code-<version>` is installed in that editor. |
| VS Code family, Codex's extension | `<scheme>://openai.chatgpt/local/<thread id>` | The rollout's `originator` is `codex_vscode`, and `openai.chatgpt-<version>` is installed in that editor. |

A session in a terminal (Windows Terminal, an editor's terminal, WezTerm, Orca) has no such link: its tab is selected as described here. After an extension link the editor's terminal is not looked for, as the session has none. A Codex thread split over several rollout files (`rollout-<time>-<thread>_<page>.jsonl`) is found by any of its pages.

**VS Code** and editors built on it (Cursor, Windsurf, VSCodium, Trae, Kiro) have no way to select one of their terminals from outside. With the **Fly Island extension** (`tixxin.fly-island`, source in `packages/vscode-extension/`) installed in that editor, after the editor window comes to the front the island opens `<scheme>://tixxin.fly-island/focus?pids=<session process chain>&title=<session title>` (`vscode`, `vscode-insiders`, `cursor`, `windsurf`, `vscodium`, `trae`, `kiro`). The editor hands the link to the window used last, which is the one just brought forward, and the extension shows the terminal whose shell is one of those processes, or else the only terminal named like the session; it does nothing when none matches. The island first looks for a `tixxin.fly-island-<version>` folder in the editor's extensions folder (`~/.vscode/extensions`, `~/.cursor/extensions`, ...; ignoring ones listed in `.obsolete`), since opening the link without the extension would make the editor offer to install it. It also skips the link when Windows kept the window behind. The log notes `editor-terminal=sent`, `no-extension` or `failed`.

## WorkBuddy 登录态与续期

在「设置 → AI 工具 → WorkBuddy」打开卡并进入连接分区，按当前状态登录、重试或退出登录；额度开关独立于本地会话。WorkBuddy 不安装 Claude/Codex hooks。登录过期只影响积分连接，不等于本地会话消失。

Fly Island 用独立的 WebView2 配置登录 WorkBuddy 官网。首次读到积分后，官网 Cookie 备份到 Windows 凭据管理器。重启 Fly Island 或 Windows 后，应用会补回仍可用的 Cookie，包括没有 `Expires` 的会话 Cookie。备份写入成功后才切换到新副本。

当前同时支持官方登录授权和旧网页 Cookie 连接；旧账号无需迁移 Cookie。网页登录按需使用独立 WebView2 配置，窗口仅在用户主动登录时显示，成功或失败读完即销毁、登录进行中才保留。有效积分缓存直接从原生内存返回，不为岛屿的 30 秒轮询常驻第二组 WebView2 进程。连接有效时按真实用量/期限续期；官方授权流程由 `workbuddy_official_flow.rs` 管理。详 [架构说明](architecture/overview.md) 及 [登录排查记录](archive/investigations/workbuddy-sign-in-persistence-2026-11.md)（历史测量）。

缺少 Cookie、网络错误、请求超时或网页加载失败会显示「暂时读不到 WorkBuddy 积分」，后台按 30 秒、1 分钟、2 分钟、5 分钟、10 分钟、15 分钟退避。恢复后重新按正常间隔读取。经过恢复仍连续两次收到服务器明确拒绝，且两次相隔至少 1 分钟时，才显示「WorkBuddy 登录已过期」并清除凭据副本。

官网匿名登录握手下发的 `session` Cookie 有 7 天的客户端期限。认证后 Cookie 的签发期限、服务端会话上限及刷新条件由 WorkBuddy 决定，公开资料未给出固定时长。登录界面未发现「记住我」控件。开启应用的问题排查日志后，可以在 `logs/fly-island.log` 中查找 `[workbuddy-auth]`。每次备份、恢复与失败判定会记录 Cookie 名称、Unix 秒到期时间、是否为会话 Cookie 和原因，Cookie 值不入日志。 [WorkBuddy 用量页](https://www.workbuddy.cn/profile/plans-usage) · [WorkBuddy 登录指南](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Installation-Win-Guide)

## Manual Smoke Test

After using the in-app installer, run these commands with the app-data scripts:

```powershell
$dir = Join-Path $env:APPDATA 'com.flyisland.app'
& "$dir\fly-island-agent-running.cmd" codex
powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\fly-island-agent-status.ps1" codex completed

& "$dir\fly-island-agent-running.cmd" claudeCode
powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\fly-island-agent-status.ps1" claudeCode completed

powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\fly-island-agent-status.ps1" claudeCode failed
```

Expected behavior:

- The island turns blue after the `fly-island-agent-running.cmd` command.
- The island returns green after the `fly-island-agent-status.ps1 ... completed` command.
- The island turns yellow after the `fly-island-agent-status.ps1 ... failed` command and returns green after clearing that status from the app.

## Notes For Manual Configuration

Manual configuration is usually unnecessary. Prefer the in-app installer because it uses the user's actual app-data path and handles Claude Code's Windows command behavior.

If you do edit Claude Code hooks manually on Windows, prefer Claude Code's exec form: put `cmd.exe` or `powershell.exe` in `command` and pass every argument through `args`. This avoids shell-selection differences between VSCode, Git Bash, PowerShell, and `cmd.exe`.
