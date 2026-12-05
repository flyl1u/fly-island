// Extra native answers for the README screenshots (shots.tsx): real song & artwork, mixed
// text/image/file clipboard history, multi-session Agent list with twin host icons, laptop
// battery, file shelf and a waiting approval.
import claudeHostIcon from "../src/assets/brands/claude-code.png";
import codexHostIcon from "../src/assets/brands/codex.webp";
import kimiHostIcon from "../src/assets/brands/kimi-code.svg";
import antigravityHostIcon from "../src/assets/brands/antigravity.svg";
import { DEFAULT_MEDIA_STATE } from "../src/features/media/mediaState";
import { QINGTIAN_LRC, qingtianCover } from "./demoMusic";

type Invoke = (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown>;

function shotsSessions(language: "zh" | "en", now: number, calm: boolean) {
  const zh = language === "zh";
  const rows = [
    {
      provider: "claudeCode", sessionId: "s0", cwd: "D:\\Projects\\fly-island",
      title: zh ? "替换 GitHub README 截图，补充新版插件演示" : "Refresh README screenshots with new plugins",
      model: "Opus 5.5", effort: "high", phase: "completed", lastMessage: null,
      updatedAt: now - 2 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0,
      host: { name: "Claude", exe: "claude.exe", kind: "app" },
    },
    {
      provider: "claudeCode", sessionId: "s1", cwd: "D:\\Projects\\fly-island",
      title: zh ? "在独立 worktree 优化剪贴板图片预览" : "Refactor clipboard image preview in a worktree",
      model: "Opus 5.5", effort: "high", phase: "running", lastMessage: null,
      updatedAt: now - 3 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0, backgroundTasks: 1,
      host: { name: "Claude", exe: "claude.exe", kind: "app" },
    },
    {
      provider: "claudeCode", sessionId: "s2", cwd: "D:\\Projects\\fly-island-website",
      title: zh ? "小岛升级了不少，官网实时演示一起更新吗" : "Sync the live web demo with the latest release",
      model: "Opus 5.5", effort: "high", phase: "completed", lastMessage: null,
      replyAsks: !calm,
      updatedAt: now - 4 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0,
      host: { name: "Claude", exe: "claude.exe", kind: "app" },
    },
    {
      provider: "codex", sessionId: "s3", cwd: "D:\\Projects\\fly-island",
      title: zh ? "修复高分屏下托盘菜单与悬浮预览位置" : "Fix tray menu scaling on mixed-DPI displays",
      model: "gpt-6-astra", effort: "medium", phase: "completed", lastMessage: null,
      updatedAt: now - 6 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0,
      host: { name: "Codex", exe: "codex.exe", kind: "app" },
    },
    {
      provider: "kimiCode", sessionId: "s4", cwd: "D:\\Projects\\cc2codex",
      title: zh ? "跨项目断点续传增加会话状态检测" : "Add cross-project interrupted session checks",
      model: "K2.5", effort: null, phase: "running", lastMessage: null,
      updatedAt: now - 12 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0,
      host: { name: "Kimi Code", exe: "kimi.exe", kind: "app" },
    },
    {
      provider: "antigravity", sessionId: "s5", cwd: "D:\\Projects\\fly-island",
      title: zh ? "适配笔记本电池曲线与无线外设电量" : "Polish laptop battery chart and device levels",
      model: "Gemini 4", effort: "high", phase: "running", lastMessage: null,
      updatedAt: now - 18 * 60_000, turnStartedAt: null, permissionMode: "default", subagents: 0,
      host: { name: "Antigravity", exe: "antigravity.exe", kind: "app" },
    },
  ];
  return rows;
}

export function installShotMocks(language: "zh" | "en", approval: boolean, calm: boolean) {
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const demo = internals.invoke.bind(internals);
  const now = Date.now();
  const sessions = shotsSessions(language, now, calm);
  let glassActive = false;
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    get_media_state: () => ({
      ...DEFAULT_MEDIA_STATE, available: true, audioActive: true, playbackStatus: "playing",
      title: language === "zh" ? "晴天" : "晴天 (Sunny Day)",
      artist: language === "zh" ? "周杰伦" : "Jay Chou",
      album: language === "zh" ? "叶惠美" : "Ye Hui Mei",
      thumbnail: qingtianCover,
      positionMs: 93_000, durationMs: 269_000, canNext: true, canPrevious: true, canSeek: true,
      canRepeat: true, repeatMode: "list", canShuffle: true, volume: 0.7, activeSessionId: "netease",
      sourceApp: "NetEase Cloud Music", updatedAt: Date.now(),
    }),
    get_lyrics: () => ({ source: "lrclib", lrc: QINGTIAN_LRC }),
    list_agent_sessions: () => sessions,
    get_agent_host_icon: (args) => {
      const target = String(args.path ?? "").toLowerCase();
      if (target.includes("claude")) return claudeHostIcon;
      if (target.includes("codex")) return codexHostIcon;
      if (target.includes("kimi")) return kimiHostIcon;
      if (target.includes("antigravity")) return antigravityHostIcon;
      return null;
    },
    get_notebook_battery: (args) => ({
      percent: 76, pluggedIn: false, charging: false, secondsRemaining: 3 * 3600 + 25 * 60,
      details: args.includeDetails ? { remainingMwh: 38_300, fullMwh: 50_400, designMwh: 56_000, rateMw: -11_200 } : null,
    }),
    get_plugins: () => ({ registry: { installed: {}, developerMode: false, indexUrl: "" }, live: {} }),
    get_plugins_index: () => [],
    get_plugin_installs: () => [],
    start_glass_capture: () => {
      glassActive = true;
      queueMicrotask(() => { if (glassActive) document.documentElement.dataset.glassBackdrop = "live"; });
      return true;
    },
    stop_glass_capture: () => {
      glassActive = false;
      return null;
    },
    set_glass_capture_region: () => null,
    agent_approval_pending: () => (approval ? [{
      id: 1, kind: "permission", agent: "claudeCode", sessionId: "s0", cwd: "D:\\Projects\\fly-island-website", toolName: "Bash",
      toolInput: { command: "pnpm build && pnpm preview --port 4173", description: language === "en" ? "Build the site and preview it locally" : "构建官网并在本地预览" },
      permissionSuggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "pnpm build:*" }], behavior: "allow", destination: "localSettings" }],
      receivedAt: now,
    }] : []),
  };
  internals.invoke = (command, args = {}, options) => {
    const answer = answers[command];
    return answer ? Promise.resolve(answer(args)) : demo(command, args, options);
  };
}
