// Stands in for the native side in the website demo: every command the island calls answers from
// the demo content, and the answers keep state (a starred clip stays starred, a read mail stays
// read, pause pauses), so a visitor can use the island as if it were installed. Nothing leaves the
// page: opening apps, files and links does nothing.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { AgentUsage, DshUsage, RelayUsage, WorkbuddyState } from "../src/features/agent-status/api";
import type { ClipboardHistoryItem } from "../src/features/clipboard/api";
import { DEFAULT_MEDIA_STATE } from "../src/features/media/mediaState";
import { OFFICE_SOURCES, type OfficeSource } from "../src/features/messages/messagePreview";
import { OFFICE_IM_CHANGED_EVENT, type OfficeClientState, type OfficeImSnapshot } from "../src/features/messages/office-im/api";
import type { MailContent } from "../src/features/messages/mail/api";
import { loadNativePluginStates } from "../src/features/plugins/native/storage";
import type { DemoContent, DemoLanguage } from "./demoData";
import { officeExamples } from "./officeExamples";
import { demoClipboardIcon, demoClipboardItems, demoShelf, demoShelfIcon, demoShelfThumbnail } from "./demoFiles";
import { QINGTIAN_LRC, qingtianCover } from "./demoMusic";

type Args = Record<string, unknown>;
export function installDemoMocks(data: DemoContent, language: DemoLanguage) {
  const now = Date.now();
  let revision = 1;

  const sessions = data.sessions.map((session, index) => ({
    provider: index === 0 ? "claudeCode" : "codex", sessionId: `s${index}`, cwd: session.cwd, title: session.title,
    model: index === 0 ? "Opus 5.5" : "gpt-6-astra", effort: index === 0 ? "high" : "medium",
    phase: ["running", "completed", "waiting"][index], lastMessage: session.message,
    updatedAt: now - [20_000, 6 * 60_000, 3 * 60_000][index], turnStartedAt: index === 0 ? now - 240_000 : null,
    permissionMode: "default", subagents: 0,
    host: index === 0 ? { name: "Windows Terminal", exe: null, kind: "terminal" } : { name: "Codex", exe: null, kind: "app" },
  }));
  const usage = (source: AgentUsage["source"], fiveHour: number, sevenDay: number, plan: string | null = null): AgentUsage => ({
    updatedAt: now, plan, models: [], source,
    fiveHour: { name: "", used: fiveHour, resetsAt: now + 2 * 3_600_000 },
    sevenDay: { name: "", used: sevenDay, resetsAt: now + 3 * 86_400_000 },
  });
  const deepseek: DshUsage = {
    updatedAt: now, available: true, source: "dshApi",
    wallets: [{ currency: "CNY", total: "42.80", granted: "0", toppedUp: "42.80" }],
  };
  const workbuddy: WorkbuddyState = { status: "connected", usage: { remaining: 640, total: 1000, updatedAt: now } };
  const relay: RelayUsage = {
    updatedAt: now,
    accounts: [{
      id: "r1", name: "New API", adapter: "newapi-account", currency: "USD", remaining: 18.6, used: 31.4, total: 50, unlimited: false,
      todaySpend: 1.2, weekSpend: 6.8, monthSpend: 21.5, allTimeSpend: 31.4, problem: null,
    }],
  };

  let clips = demoClipboardItems(language, now);
  const clipboard = () => ({
    settings: { enabled: true, captureImages: true, maxItems: 100, shortcut: "Ctrl+Shift+V", shortcutEnabled: true },
    items: clips,
  });
  const updateClip = (id: unknown, change: (clip: ClipboardHistoryItem) => ClipboardHistoryItem) => {
    clips = clips.map((clip) => (clip.id === id ? change(clip) : clip));
    return clipboard();
  };

  // Minutes ago, newest first: a busy afternoon rather than everything at once.
  const qqDelays = [1.5, 10, 25, 42, 68, 95, 140, 165, 190, 220, 245];
  let qqItems = data.qq.map((item, index) => ({ id: `q${index}`, ...item, createdAt: now - (qqDelays[index] ?? (index + 1) * 20) * 60_000 }));
  const qq = () => ({ revision: ++revision, enabled: true, status: "listening", error: null, items: qqItems });
  let wechatEnabled = true;
  let wechatPreviewEnabled = true;
  let wechatHideMinimizedTaskbar = false;
  let wechatPending = true;
  const wechatDelays = [0.75, 5, 15, 30, 48, 70, 90, 105, 130, 150, 170, 190, 200, 220, 250];
  let wechatMessages = data.wechat.map((item, index) => ({
    id: `wx${index + 1}`,
    contact: item.contact,
    body: item.body,
    receivedAt: now - (wechatDelays[index] ?? (index + 1) * 20) * 60_000,
  }));
  const wechat = () => ({
    revision: ++revision,
    enabled: wechatEnabled,
    status: wechatEnabled ? ("listening" as const) : ("disabled" as const),
    pending: wechatPending,
    lastAttentionAt: wechatMessages[0]?.receivedAt ?? null,
    error: null,
    previewEnabled: wechatPreviewEnabled,
    previewStatus: wechatPreviewEnabled ? ("ready" as const) : ("off" as const),
    hideMinimizedTaskbar: wechatHideMinimizedTaskbar,
    messages: wechatMessages,
  });
  const { enabled: plugins } = loadNativePluginStates();
  const officeClient = (source: OfficeSource, minutes: number): OfficeClientState => {
    const enabled = plugins[source];
    return {
      enabled, status: enabled ? "listening" : "disabled", pending: enabled,
      lastAttentionAt: enabled ? now - minutes * 60_000 : null, error: null,
      examples: officeExamples[language][source].map(([title, body], index) => ({
        id: `${source}-${index}`, title, body, receivedAt: now - (minutes + index * 12) * 60_000,
      })),
    };
  };
  const office: OfficeImSnapshot = {
    revision: ++revision, dingtalk: officeClient("dingtalk", 2),
    feishu: officeClient("feishu", 9), wecom: officeClient("wecom", 21),
  };
  async function remindOffice(source: OfficeSource) {
    const client = office[source];
    if (!client.enabled || client.pending) return;
    const receivedAt = Date.now();
    office[source] = {
      ...client, pending: true, lastAttentionAt: receivedAt,
      examples: client.examples?.map((item, index) => index === 0 ? { ...item, receivedAt } : item),
    };
    office.revision = ++revision;
    await emit(OFFICE_IM_CHANGED_EVENT, { ...office });
  }
  // Minutes ago: today, yesterday and earlier in the week. Reading one marks only that one read.
  const mailDelays = [5, 40, 180, 240, 360, 520, 26 * 60, 2 * 24 * 60, 3 * 24 * 60];
  let mails = data.mail.map((item, index) => ({
    id: `mail:${index + 1}`, uid: index + 1, sender: item.sender, subject: item.subject,
    receivedAt: now - (mailDelays[index] ?? (index + 1) * 60) * 60_000, unread: item.unread,
  }));
  const mail = () => [{
    revision: ++revision, email: "demo@qq.com", configured: true, enabled: true, syncing: false, status: "connected",
    unreadCount: mails.filter((item) => item.unread).length, lastSyncedAt: now, error: null, items: mails,
  }];
  const readMail = (id: unknown): MailContent => {
    const message = data.mail[mails.findIndex((item) => item.id === id)];
    return {
      id: String(id), content: message?.body ?? "", contentType: "text/plain",
      attachments: message?.attachment
        ? [{ part: "2", name: message.attachment, size: 184_000, mime: "application/pdf" }] : [],
    };
  };

  // Keep the promo track at a lyric-rich point when the tour first gets to the player.
  const songs = [
    {
      title: language === "zh" ? "晴天" : "晴天 (Sunny Day)", artist: language === "zh" ? "周杰伦" : "Jay Chou",
      album: language === "zh" ? "叶惠美" : "Ye Hui Mei", thumbnail: qingtianCover,
      lyrics: QINGTIAN_LRC, duration: 269_000, start: 65_000,
    },
    {
      ...data.bonusSong, thumbnail: demoShelfThumbnail("f0"),
      lyrics: data.bonusSong.lyrics.map((line, index) => `[00:${String(index * 5).padStart(2, "0")}.00]${line}`).join("\n"),
      duration: 188_000, start: 0,
    },
  ];
  let song = 0;
  let playing = true;
  let position = songs[song].start;
  let since = Date.now();
  const elapsed = () => (playing ? position + (Date.now() - since) : position) % songs[song].duration;
  const media = () => {
    const current = songs[song];
    return {
      ...DEFAULT_MEDIA_STATE, available: true, audioActive: playing, playbackStatus: playing ? "playing" : "paused",
      title: current.title, artist: current.artist, album: current.album, thumbnail: current.thumbnail,
      positionMs: elapsed(), durationMs: current.duration, canNext: true, canPrevious: true, canSeek: true,
      sourceApp: "NetEase Cloud Music", updatedAt: Date.now(),
    };
  };
  const switchSong = (step: number) => {
    song = (song + step + songs.length) % songs.length;
    position = songs[song].start;
    since = Date.now();
    playing = true;
    return media();
  };
  let { items: shelf } = demoShelf(language, now);

  mockIPC((command, payload) => {
    const args = (payload ?? {}) as Args;
    switch (command) {
      case "get_launch_at_startup": return false;
      case "get_default_todo_save_directory": return "D:\\Notes";
      case "save_todo_markdown": return { filePath: `D:\\Notes\\${String(args.date)}.md` };
      case "get_clipboard_history":
      case "set_clipboard_history_settings": return clipboard();
      case "copy_clipboard_history_item": return updateClip(args.id, (clip) => ({ ...clip, copiedAt: Date.now() }));
      case "toggle_clipboard_history_favorite": return updateClip(args.id, (clip) => ({ ...clip, favorite: !clip.favorite }));
      case "set_clipboard_history_item_note": return updateClip(args.id, (clip) => ({ ...clip, note: String(args.note ?? "") || undefined }));
      case "delete_clipboard_history_item": clips = clips.filter((clip) => clip.id !== args.id); return clipboard();
      case "delete_clipboard_history_items": clips = clips.filter((clip) => !(args.ids as string[]).includes(clip.id)); return clipboard();
      case "read_clipboard_history_image":
      case "read_clipboard_history_thumbnail": return clips.find((clip) => clip.id === args.id)?.image?.thumbnailDataUrl ?? "";
      case "read_clipboard_history_file_icon": return demoClipboardIcon(args.id);
      case "clear_clipboard_history": clips = clips.filter((clip) => clip.favorite); return clipboard();
      case "get_file_shelf":
      case "start_file_shelf_drag":
      case "set_file_shelf_options": return { items: shelf };
      case "toggle_file_shelf_pin": shelf = shelf.map((item) => item.id === args.id ? { ...item, pinned: !item.pinned } : item); return { items: shelf };
      case "get_file_shelf_icon": return demoShelfIcon(args.id);
      case "get_file_shelf_thumbnail": return demoShelfThumbnail(args.id);
      case "remove_file_shelf_items": shelf = shelf.filter((item) => !(args.ids as string[]).includes(item.id)); return { items: shelf };
      case "clear_file_shelf": shelf = []; return { items: shelf };
      case "list_agent_sessions": return sessions;
      case "agent_sessions_in_front":
      case "agent_approval_pending": return [];
      case "list_plugin_views": return { views: [], status: [] };
      case "get_agent_status": return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: "running", updatedAt: now }, updatedAt: now, statusPath: "" };
      case "get_agent_usage": return usage("hud", 38, 54, "Max");
      case "get_codex_usage": return usage("codex", 21, 47, "Pro");
      case "get_kimi_usage": return usage("kimi", 18, 42);
      case "get_zcode_usage": return usage("zcode", 55, 36);
      case "get_antigravity_usage": return usage("antigravity", 30, 44);
      case "get_dsh_usage": return deepseek;
      case "get_workbuddy_usage": return workbuddy;
      case "get_relay_usage": return relay;
      case "get_agent_hooks_state": return { claudeCode: "installed", codex: "installed" };
      case "get_reply_marker_state": return { installed: false, outdated: false, path: "", content: "" };
      case "get_media_state": return media();
      case "get_media_diagnostics": return { players: [] };
      case "media_play_pause": position = elapsed(); since = Date.now(); playing = !playing; return media();
      case "media_seek": position = Math.max(0, Number(args.positionMs) || 0); since = Date.now(); return media();
      case "media_next": return switchSong(1);
      case "media_previous": return switchSong(-1);
      case "get_audio_level": return { active: playing, peak: playing ? 0.4 + Math.random() * 0.4 : 0, updatedAt: Date.now() };
      case "get_lyrics": {
        const title = (args.query as { title?: string } | undefined)?.title;
        return { source: "lrclib", lrc: (songs.find((track) => track.title === title) ?? songs[song]).lyrics };
      }
      case "get_foreground_fullscreen": return { active: false, onIslandMonitor: false };
      case "set_island_interaction": return "disabled";
      case "get_island_top_attachment": return true;
      case "get_notification_capture_config": return { enabled: false, captureSound: "off", apps: [] };
      case "get_captured_notifications":
      case "get_notification_history":
      case "list_notification_app_entries": return [];
      case "get_qq_notification_state":
      case "set_qq_notifications_enabled":
      case "request_qq_notification_access": return command === "request_qq_notification_access" ? "allowed" : qq();
      case "clear_qq_notifications": qqItems = []; return qq();
      case "cancel_plugin_install": return false;
      case "get_telegram_notification_state": return { revision: 0, enabled: false, status: "disabled", items: [], error: null };
      case "get_office_im_state": return { ...office };
      case "set_office_im_enabled":
      case "clear_office_im":
      case "open_office_im": {
        const client = OFFICE_SOURCES.find((source) => source === args.client);
        if (!client) return null;
        const current = office[client];
        const enabled = command === "set_office_im_enabled" ? args.enabled === true : current.enabled;
        const pending = command === "set_office_im_enabled" && enabled && current.pending;
        office[client] = { ...current, enabled, status: enabled ? "listening" : "disabled", pending };
        const snapshot = { ...office, revision: ++revision };
        office.revision = snapshot.revision;
        if (command === "open_office_im") return emit(OFFICE_IM_CHANGED_EVENT, snapshot);
        return snapshot;
      }
      case "dismiss_qq_contact": qqItems = qqItems.filter((item) => item.title !== args.title); return qq();
      case "dismiss_wechat_conversation": {
        const contact = wechatMessages.find((item) => item.id === args.messageId)?.contact;
        wechatMessages = wechatMessages.filter((item) => item.contact !== contact);
        return wechat();
      }
      case "open_wechat_conversation":
      case "launch_wechat_conversation":
        wechatPending = false;
        return true;
      case "open_wechat":
      case "launch_wechat":
        wechatPending = false;
        return wechat();
      case "clear_wechat_reminders":
      case "clear_wechat_messages":
      case "clear_wechat_notifications":
        wechatMessages = [];
        wechatPending = false;
        return wechat();
      case "get_wechat_reminder_state":
      case "set_wechat_reminders_enabled":
      case "set_wechat_message_preview_enabled":
      case "set_wechat_minimized_taskbar_hidden":
        if (typeof args.enabled === "boolean") wechatEnabled = args.enabled;
        if (typeof args.previewEnabled === "boolean") wechatPreviewEnabled = args.previewEnabled;
        if (typeof args.hideMinimizedTaskbar === "boolean") wechatHideMinimizedTaskbar = args.hideMinimizedTaskbar;
        if (typeof args.hidden === "boolean") wechatHideMinimizedTaskbar = args.hidden;
        return wechat();
      case "get_qq_mail_state": return mail();
      case "read_qq_mail": return readMail(args.messageId);
      case "mark_qq_mail_read": mails = mails.map((item) => (item.id === args.messageId ? { ...item, unread: false } : item)); return mail()[0];
      case "set_qq_mail_enabled": return mail()[0];
      case "has_translation_secret": return true;
      case "translate_text": return new Promise((resolve) => {
        const text = String(args.text ?? "").trim();
        setTimeout(() => resolve(text === data.tour.translate ? data.tour.translated : data.translation.offline), 380);
      });
      case "set_translation_shortcut": return args.shortcut;
      case "read_translation_clipboard": return data.tour.translate;
      case "updater_configured": return false;
      case "list_sound_packs": return [];
      case "plugin:window|is_visible": return true;
      default: return null;
    }
  }, { shouldMockEvents: true });
  mockWindows("main");
  return remindOffice;
}
