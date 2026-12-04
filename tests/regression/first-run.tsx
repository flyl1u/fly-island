// What a new user sees the first time the island starts: the fly-island-* storage emptied, then
// seeded by the same first-launch step main.tsx runs, with a quiet desktop behind it (nothing
// playing, no messages, no Agent sessions). ?lang=en shows the English interface; ?test=1 runs
// automated checks for the collapsed and expanded first-run states.
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY, TRANSLATIONS } from "../../src/i18n";
import { IslandApp } from "../../src/windows/island/IslandApp";
import { trackIslandTopEdge } from "../../src/windows/island/topEdge";
import { installSameWindowStorageEvents } from "../../src/lib/sameWindowStorageEvents";
import { initializeFirstLaunchDefaults } from "../../src/windows/island/initializeDefaults";
import { applyDocumentTheme } from "../../src/features/appearance/useDocumentTheme";
import { loadSettings } from "../../src/features/appearance/storage";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import type { FileShelfItem } from "../../src/features/file-shelf/api";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const query = new URLSearchParams(location.search);
const english = query.get("lang") === "en";
const runChecks = query.has("test");

// The page borrows the island's keys; whatever the browser profile had comes back on leaving.
const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
window.addEventListener("beforeunload", () => {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) localStorage.removeItem(key);
  for (const [key, value] of original) localStorage.setItem(key, value);
});
for (const key of original.keys()) localStorage.removeItem(key);
if (english) localStorage.setItem(LOCALE_STORAGE_KEY, "en");

let shelf: FileShelfItem[] = [];
const now = Date.now();
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  switch (command) {
    case "get_launch_at_startup": return true;
    case "get_clipboard_history":
    case "set_clipboard_history_settings":
      return { settings: { enabled: true, captureImages: true, maxItems: 75, shortcut: "Alt+C", shortcutEnabled: true }, items: [] };
    case "get_file_shelf":
    case "set_file_shelf_options": return { items: shelf };
    case "add_file_shelf_welcome":
      shelf = [{ id: "welcome", path: `C:\\Users\\you\\AppData\\${String(args.fileName)}`, name: String(args.fileName), isDir: false,
        size: String(args.content ?? "").length, addedAt: now, pinned: false, missing: false }] as FileShelfItem[];
      return { items: shelf };
    case "list_agent_sessions":
    case "agent_sessions_in_front":
    case "agent_approval_pending":
    case "get_captured_notifications":
    case "get_notification_history":
    case "list_notification_app_entries":
    case "list_sound_packs": return [];
    case "list_plugin_views": return { views: [], status: [] };
    case "get_agent_status": return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: "idle", updatedAt: 0 }, updatedAt: now, statusPath: "" };
    case "get_agent_hooks_state": return { claudeCode: "notInstalled", codex: "notInstalled" };
    case "get_reply_marker_state": return { installed: false, outdated: false, path: "", content: "" };
    case "get_media_state": return { ...DEFAULT_MEDIA_STATE, updatedAt: Date.now() };
    case "get_media_diagnostics": return { players: [] };
    case "get_audio_level": return { active: false, peak: 0, updatedAt: Date.now() };
    case "get_foreground_fullscreen": return { active: false, onIslandMonitor: false };
    case "set_island_interaction": return "disabled";
    case "get_island_top_attachment": return true;
    case "get_notification_capture_config": return { enabled: false, captureSound: "off", apps: [] };
    case "get_qq_notification_state":
    case "set_qq_notifications_enabled": return { revision: 1, enabled: true, status: "waitingForQq", error: null, items: [] };
    case "get_telegram_notification_state": return { revision: 0, enabled: false, status: "disabled", items: [], error: null };
    case "get_wechat_reminder_state":
    case "set_wechat_reminders_enabled":
      return { revision: 1, enabled: true, status: "waitingForWechat", pending: false, lastAttentionAt: null, error: null,
        previewEnabled: false, previewStatus: "off", hideMinimizedTaskbar: false, messages: [] };
    case "get_office_im_state": {
      const idle = { enabled: true, status: "waitingForClient", pending: false, lastAttentionAt: null, error: null, examples: [] };
      return { revision: 1, dingtalk: idle, feishu: idle, wecom: idle };
    }
    case "get_qq_mail_state": return [];
    case "locate_weather": return { location: { name: english ? "Beijing · China" : "北京 · 中国", latitude: 39.9, longitude: 116.4 }, source: "ip" };
    case "get_current_weather": return { temperature: 18, code: 1, observedAt: Date.now(), fetchedAt: Date.now() };
    case "updater_configured": return false;
    case "plugin:window|is_visible": return true;
    default: return null;
  }
}, { shouldMockEvents: true });
mockWindows("main");

await initializeFirstLaunchDefaults(true);
applyDocumentTheme(loadSettings());
trackIslandTopEdge();
installSameWindowStorageEvents();
const root = createRoot(document.getElementById("root")!);
const app = (
  <StrictMode>
    <I18nProvider>
      <IslandApp />
    </I18nProvider>
  </StrictMode>
);

if (!runChecks) {
  root.render(app);
} else {
  const results: string[] = [];
  const check = (condition: unknown, label: string) => {
    results.push(`${condition ? "PASS" : "FAIL"} ${label}`);
    if (!condition) throw new Error(label);
  };
  const wait = (ms = 120) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
  const t = TRANSLATIONS[english ? "en" : "zh-CN"];
  try {
    await act(async () => { root.render(app); });
    await wait(200);
    const pill = document.querySelector<HTMLElement>(".island__collapsed");
    check(Boolean(pill), "collapsed island pill renders on first launch");
    const pillText = pill?.textContent ?? "";
    check(pillText.includes(t.island.pendingTodos(1)), `collapsed pill shows welcome todo summary (${pillText.trim()})`);
    await act(async () => { pill?.click(); });
    await wait(200);
    const expanded = document.querySelector<HTMLElement>(".island__expanded");
    check(Boolean(expanded), "clicking collapsed pill expands the island");
    const expandedText = expanded?.textContent ?? "";
    check(expandedText.includes(t.todo.welcome), "expanded todo view shows the welcome todo");
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    results.push(`FAIL ${String(error)}`);
    document.documentElement.dataset.testResult = "failed";
  } finally {
    const output = document.getElementById("results");
    if (output) output.textContent = results.join("\n");
  }
}
