// Extra native answers for the README screenshots (shots.tsx): real song & artwork, mixed
// text/image/file clipboard history, multi-session Agent list with twin host icons, laptop
// battery, every quota ring, the office messengers, file shelf and a waiting approval.
import claudeHostIcon from "../src/assets/brands/claude-code.png";
import codexHostIcon from "../src/assets/brands/codex.webp";
import kimiHostIcon from "../src/assets/brands/kimi-code.svg";
import antigravityHostIcon from "../src/assets/brands/antigravity.svg";
import { DEFAULT_MEDIA_STATE } from "../src/features/media/mediaState";
import qingtianCover from "./shots-cover-qingtian.jpg";
import { shotsClipboardIcons, shotsShelf, shotsShelfIcon, shotsShelfThumbnail } from "./shotsFiles";

type Invoke = (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown>;

const QINGTIAN_LRC = [
  "[00:29.30]故事的小黄花",
  "[00:32.77]从出生那年就飘着",
  "[00:36.18]童年的荡秋千",
  "[00:39.61]随记忆一直晃到现在",
  "[00:49.65]吹着前奏望着天空",
  "[00:53.04]我想起花瓣试着掉落",
  "[00:56.55]为你翘课的那一天 花落的那一天",
  "[01:00.57]教室的那一间 我怎么看不见",
  "[01:04.07]消失的下雨天 我好想再淋一遍",
  "[01:09.84]没想到失去的勇气我还留着",
  "[01:15.88]好想再问一遍 你会等待还是离开",
  "[01:24.87]刮风这天 我试过握着你手",
  "[01:30.48]但偏偏 雨渐渐 大到我看你不见",
  "[01:38.83]还要多久 我才能在你身边",
  "[01:45.43]等到放晴的那天 也许我会比较好一点",
  "[01:52.98]从前从前 有个人爱你很久",
].join("\n");

function shotsClipboard(language: "zh" | "en", now: number) {
  const zh = language === "zh";
  return {
    settings: { enabled: true, captureImages: true, maxItems: 100, shortcut: "Ctrl+Shift+V", shortcutEnabled: true },
    items: [
      {
        id: "sc0", kind: "text", hash: "sc0", createdAt: now - 60_000, copiedAt: now - 60_000,
        favorite: true, note: zh ? "发布构建" : "Release build",
        preview: "pnpm tauri build --no-bundle", text: "pnpm tauri build --no-bundle",
      },
      {
        id: "sc1", kind: "image", hash: "sc1", createdAt: now - 4 * 60_000, copiedAt: now - 4 * 60_000,
        favorite: false, note: zh ? "晚霞壁纸" : "Sunset shot",
        preview: zh ? "图片 · 1920×1080" : "Image · 1920×1080",
        image: {
          width: 1920, height: 1080, byteSize: 428_600,
          originalPath: "D:\\Screenshots\\sunset.png", thumbnailPath: "sunset-thumb.png",
          thumbnailDataUrl: shotsClipboardIcons.photo,
        },
      },
      {
        id: "sc2", kind: "text", hash: "sc2", createdAt: now - 11 * 60_000, copiedAt: now - 11 * 60_000,
        favorite: false, preview: zh ? "季度报告.pdf" : "Quarterly report.pdf",
        files: [zh ? "D:\\Shelf\\季度报告.pdf" : "D:\\Shelf\\Quarterly report.pdf"],
      },
      {
        id: "sc3", kind: "text", hash: "sc3", createdAt: now - 19 * 60_000, copiedAt: now - 19 * 60_000,
        favorite: false, preview: zh ? "年度预算.xlsx 等 2 个文件" : "Budget 2027.xlsx and 1 more",
        files: [zh ? "D:\\Shelf\\年度预算.xlsx" : "D:\\Shelf\\Budget 2027.xlsx", zh ? "D:\\Shelf\\项目资料" : "D:\\Shelf\\Project files"],
      },
      {
        id: "sc4", kind: "text", hash: "sc4", createdAt: now - 35 * 60_000, copiedAt: now - 35 * 60_000,
        favorite: true, note: "GitHub",
        preview: "https://github.com/flyl1u/fly-island", text: "https://github.com/flyl1u/fly-island",
      },
    ],
  };
}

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
  const clipboard = shotsClipboard(language, now);
  const sessions = shotsSessions(language, now, calm);
  const usage = (fiveHour: number, sevenDay: number, source: string) => ({
    updatedAt: now, plan: null, models: [], source,
    fiveHour: { name: "", used: fiveHour, resetsAt: now + 2 * 3_600_000 },
    sevenDay: { name: "", used: sevenDay, resetsAt: now + 3 * 86_400_000 },
  });
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    get_media_state: () => ({
      ...DEFAULT_MEDIA_STATE, available: true, audioActive: true, playbackStatus: "playing",
      title: language === "zh" ? "晴天" : "晴天 (Sunny Day)",
      artist: language === "zh" ? "周杰伦" : "Jay Chou",
      album: language === "zh" ? "叶惠美" : "Ye Hui Mei",
      thumbnail: qingtianCover,
      positionMs: 93_000, durationMs: 269_000, canNext: true, canPrevious: true, canSeek: true,
      sourceApp: "NetEase Cloud Music", updatedAt: Date.now(),
    }),
    get_lyrics: () => ({ source: "lrclib", lrc: QINGTIAN_LRC }),
    get_clipboard_history: () => clipboard,
    set_clipboard_history_settings: () => clipboard,
    read_clipboard_history_thumbnail: (args) => (args.id === "sc1" ? shotsClipboardIcons.photo : ""),
    read_clipboard_history_file_icon: (args) => (args.id === "sc2" ? shotsClipboardIcons.pdf : args.id === "sc3" ? shotsClipboardIcons.xlsx : null),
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
    get_antigravity_usage: () => usage(30, 44, "antigravity"),
    get_kimi_usage: () => usage(18, 42, "kimi"),
    get_zcode_usage: () => usage(55, 36, "zcode"),
    get_relay_usage: () => ({ updatedAt: now, accounts: [{
      id: "r1", name: "New API", adapter: "newapi-account", currency: "USD", remaining: 18.6, used: 31.4, total: 50, unlimited: false,
      todaySpend: 1.2, weekSpend: 6.8, monthSpend: 21.5, allTimeSpend: 31.4, problem: null,
    }] }),
    get_dsh_usage: () => ({ updatedAt: now, available: true, source: "dshApi", wallets: [{ currency: "CNY", total: "42.80", granted: "0", toppedUp: "42.80" }] }),
    get_workbuddy_usage: () => ({ status: "connected", usage: { remaining: 640, total: 1000, updatedAt: now } }),
    get_file_shelf: () => shotsShelf(language),
    set_file_shelf_options: () => shotsShelf(language),
    get_file_shelf_icon: (args) => shotsShelfIcon(args.id),
    get_file_shelf_thumbnail: (args) => shotsShelfThumbnail(args.id),
    // DingTalk, Feishu and WeCom each have a reminder waiting, so their tabs show the new-message dot.
    get_office_im_state: () => {
      const client = (minutes: number) => ({ enabled: true, status: "listening", pending: true, lastAttentionAt: now - minutes * 60_000, error: null });
      return { revision: 1, dingtalk: client(2), feishu: client(9), wecom: client(21) };
    },
    get_plugins: () => ({ registry: { installed: {}, developerMode: false, indexUrl: "" }, live: {} }),
    get_plugins_index: () => [],
    get_plugin_installs: () => [],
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
