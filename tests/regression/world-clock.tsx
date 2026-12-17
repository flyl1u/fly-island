import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY, TRANSLATIONS } from "../../src/i18n";
import { DEFAULT_SETTINGS, FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults";
import type { IslandSettings } from "../../src/features/appearance/types";
import { NATIVE_PLUGINS_KEY, setNativePluginInstalled } from "../../src/features/plugins/native";
import { setClockWeatherSettings } from "../../src/features/weather";
import { CLOCK_WEATHER_KEY, loadClockWeatherSettings } from "../../src/features/weather/storage";
import { getDayOffset } from "../../src/features/weather/worldClock";
import { SETTINGS_FOCUS_STORAGE_KEY } from "../../src/windows/settings/storage";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";

const query = new URLSearchParams(location.search);
const shot = query.get("shot");
const locale = query.get("lang") === "en" ? "en" : "zh-CN";
const theme = query.get("theme") === "light" ? "light" : "dark";
const material = (query.get("material") ?? "classic") as IslandSettings["material"];
const fontPercent = Number(query.get("font")) || 100;
const t = TRANSLATIONS[locale].worldClock;

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: !shot });
if (shot) {
  const resultsEl = document.getElementById("results");
  if (resultsEl) resultsEl.style.display = "none";
}

// Clear app keys so every run starts deterministically.
for (const key of Object.keys(localStorage).filter((k) => k.startsWith("fly-island-"))) localStorage.removeItem(key);
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
localStorage.setItem("fly-island-detached-settings", "true");
localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify(["clockWeather"]));

// Pick a timezone guaranteed to be on a different calendar day from system local time right now.
function pickCrossDayZone(now: Date): { timeZone: string; label: string } {
  const candidates = [
    { timeZone: "Australia/Sydney", label: locale === "zh-CN" ? "悉尼" : "Sydney" },
    { timeZone: "Pacific/Auckland", label: locale === "zh-CN" ? "奥克兰" : "Auckland" },
    { timeZone: "Asia/Tokyo", label: locale === "zh-CN" ? "东京" : "Tokyo" },
    { timeZone: "America/New_York", label: locale === "zh-CN" ? "纽约" : "NYC" },
    { timeZone: "Pacific/Honolulu", label: locale === "zh-CN" ? "夏威夷" : "Honolulu" },
    { timeZone: "Pacific/Kiritimati", label: locale === "zh-CN" ? "基里巴斯" : "Kiritimati" },
  ];
  return candidates.find((c) => getDayOffset(now, c.timeZone) !== 0) ?? candidates[0];
}

const sampleClocks = (crossDayFirst: boolean) => {
  const cross = pickCrossDayZone(new Date());
  const base = [
    { id: "wc-ny", timeZone: "America/New_York", label: locale === "zh-CN" ? "纽约" : "NYC" },
    { id: "wc-ldn", timeZone: "Europe/London", label: locale === "zh-CN" ? "伦敦" : "LDN" },
    { id: "wc-tyo", timeZone: "Asia/Tokyo", label: locale === "zh-CN" ? "东京" : "Tokyo" },
    { id: "wc-syd", timeZone: "Australia/Sydney", label: locale === "zh-CN" ? "悉尼" : "Sydney" },
  ];
  if (!crossDayFirst) return base;
  const deduped = base.filter((item) => item.timeZone !== cross.timeZone);
  return [{ id: "wc-cross", ...cross }, ...deduped.slice(0, 3)];
};

const city = { name: "Beijing", latitude: 39.9, longitude: 116.4 };
const baseSettings: IslandSettings = {
  ...DEFAULT_SETTINGS,
  colorScheme: theme,
  material,
  islandFontPercent: fontPercent,
  collapsedAutoWidth: true,
  collapsedAutoWidthMin: FIRST_LAUNCH_SETTINGS.collapsedAutoWidthMin,
  collapsedAutoWidthMax: FIRST_LAUNCH_SETTINGS.collapsedAutoWidthMax,
  collapsedWidth: 360,
  autoTuck: false,
  autoCollapseSeconds: 0,
  agentAlertWaiting: false,
  agentAlertCompleted: false,
  agentAlertFailed: false,
  weatherShowInBar: false,
  worldClockShowInBar: false,
};
localStorage.setItem("fly-island-settings", JSON.stringify(baseSettings));
localStorage.setItem(CLOCK_WEATHER_KEY, JSON.stringify({
  showClock: true,
  showWeather: true,
  rainAlerts: false,
  location: city,
  worldClocks: shot === "panel-empty" ? [] : sampleClocks(true),
  showSecondaryClock: true,
}));

mockWindows("main");
mockIPC((command) => {
  switch (command) {
    case "get_current_weather":
      return { temperature: 22, code: 1, observedAt: Date.now(), fetchedAt: Date.now() };
    case "get_weather_forecast":
      return { utcOffsetSeconds: 28_800, current: { temperature: 22, feelsLike: 21, humidity: 50, windSpeed: 8, code: 1 }, hourly: [], daily: [] };
    case "get_media_state":
      return { ...DEFAULT_MEDIA_STATE, updatedAt: Date.now() };
    case "get_audio_level":
      return { active: false, peak: 0, updatedAt: Date.now() };
    case "get_clipboard_history":
      return { settings: { enabled: true, captureImages: true, maxItems: 50, shortcut: "", shortcutEnabled: false }, items: [] };
    case "get_file_shelf":
      return { items: [] };
    case "get_qq_mail_state":
      return [];
    case "get_qq_notification_state":
    case "set_qq_notifications_enabled":
      return { revision: 1, enabled: false, status: "idle", items: [], error: null };
    case "set_wechat_reminders_enabled":
    case "get_wechat_reminders_state":
      return { revision: 1, enabled: false, status: "idle", pending: false, lastAttentionAt: null, error: null, previewEnabled: false, previewStatus: "off", hideMinimizedTaskbar: false, messages: [] };
    case "get_telegram_notifications_state":
    case "set_telegram_notifications_enabled":
      return { revision: 1, enabled: false, status: "idle", items: [], error: null };
    case "get_office_im_state":
    case "set_office_im_enabled":
    case "clear_office_im":
      return { revision: 1, dingtalk: { enabled: false, status: "idle", pending: false, lastAttentionAt: null, error: null }, feishu: { enabled: false, status: "idle", pending: false, lastAttentionAt: null, error: null }, wecom: { enabled: false, status: "idle", pending: false, lastAttentionAt: null, error: null } };
    case "get_agent_status":
      return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: "idle", updatedAt: 0 }, updatedAt: Date.now(), statusPath: "" };
    case "list_agent_sessions":
    case "agent_sessions_in_front":
    case "agent_approval_pending":
    case "get_captured_notifications":
    case "get_notification_history":
    case "list_notification_app_entries":
      return [];
    case "list_plugin_views":
      return { views: [], status: [] };
    case "get_agent_usage":
    case "get_codex_usage":
    case "get_dsh_usage":
    case "get_kimi_usage":
    case "get_zcode_usage":
    case "get_antigravity_usage":
    case "get_relay_usage":
    case "get_notebook_battery":
      return null;
    case "get_workbuddy_usage":
      return { status: "signedOut" };
    case "get_plugins":
      return { registry: { installed: {}, developerMode: false, indexUrl: "" }, live: {} };
    case "get_notification_capture_config":
      return { enabled: false, captureSound: "off", apps: [] };
    case "get_foreground_fullscreen":
      return { active: false, onIslandMonitor: false };
    case "get_island_top_attachment":
      return true;
    case "set_island_interaction":
      return "disabled";
    case "get_media_diagnostics":
      return { players: [] };
    case "get_media_shortcut_errors":
      return {};
    case "get_agent_hooks_state":
      return { claudeCode: "notInstalled", codex: "notInstalled" };
    case "get_reply_marker_state":
      return { installed: false, outdated: false, path: "", content: "" };
    case "get_launch_at_startup":
    case "is_launch_at_startup_disabled":
    case "has_translation_secret":
    case "updater_configured":
      return false;
    case "plugin:window|is_visible":
      return true;
    case "plugin:app|version":
      return "3.7.0";
    case "get_default_todo_save_directory":
      return "D:\\Notes";
    default:
      return null;
  }
}, { shouldMockEvents: true });

const { IslandApp } = await import("../../src/windows/island/IslandApp");
const { ClockWeatherSettingsPage } = await import("../../src/windows/settings/ClockWeatherSettingsPage");

if (material !== "classic") {
  // Give glass screenshots a subtle colorful wallpaper backdrop so translucency is visible.
  document.body.style.background = theme === "light"
    ? "linear-gradient(135deg, #c9e6ff 0%, #f3daf8 50%, #ffe6c9 100%)"
    : "linear-gradient(135deg, #162447 0%, #2b1d4d 50%, #103747 100%)";
} else {
  document.body.style.background = theme === "light" ? "#e9ebf0" : "#121318";
}
document.documentElement.dataset.theme = theme;
document.documentElement.dataset.tone = theme;

function SettingsHarness({ narrow, onPreview }: { narrow: boolean; onPreview: (mode: string) => void }) {
  const [settings, setSettings] = useState<IslandSettings>(baseSettings);
  return (
    <div
      className="settings-shot-shell"
      data-tone={theme}
      style={{
        width: narrow ? "560px" : "680px",
        height: narrow ? "420px" : "600px",
        overflowY: "auto",
        margin: "16px auto",
        padding: "16px 20px",
        borderRadius: "14px",
        background: "var(--color-window)",
        color: "var(--text-1)",
        boxSizing: "border-box",
      }}
    >
      <ClockWeatherSettingsPage
        settings={settings}
        onSettingsChange={setSettings}
        onPreview={(mode) => onPreview(mode)}
      />
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
const results = document.getElementById("results")!;
const settle = (ms = 120) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

// Visual screenshot mode: render requested scene and mark ready.
if (shot) {
  if (shot === "settings" || shot === "settings-narrow") {
    root.render(
      <I18nProvider>
        <SettingsHarness narrow={shot === "settings-narrow"} onPreview={() => {}} />
      </I18nProvider>,
    );
    await settle(250);
  } else {
    root.render(<I18nProvider><IslandApp /></I18nProvider>);
    await settle(500);
    if (shot === "panel" || shot === "panel-empty") {
      document.querySelector<HTMLButtonElement>(".island__clock-button")?.click();
      await settle(450);
    }
  }
  document.documentElement.dataset.testResult = "passed";
  document.documentElement.dataset.shotReady = "1";
} else {
  const messages: string[] = [];
  const check = (condition: unknown, label: string) => {
    if (!condition) throw new Error(label);
    messages.push(`PASS ${label}`);
  };
  const patchSettings = (patch: Partial<IslandSettings>) => act(async () => {
    const current = JSON.parse(localStorage.getItem("fly-island-settings")!);
    localStorage.setItem("fly-island-settings", JSON.stringify({ ...current, ...patch }));
    window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings" }));
  });
  const setInputValue = async (input: HTMLInputElement, value: string) => act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  try {
    await act(async () => { root.render(<StrictMode><I18nProvider><IslandApp /></I18nProvider></StrictMode>); });
    await settle(500);

    // 1. Collapsed dual clock with cross-day badge
    const group = document.querySelector<HTMLElement>(".collapsed-clock-group");
    const primary = document.querySelector<HTMLElement>(".collapsed-clock");
    const secondary = document.querySelector<HTMLElement>(".collapsed-clock__secondary-time");
    const dayBadge = document.querySelector<HTMLElement>(".collapsed-clock__day-badge");
    check(Boolean(group && primary && secondary), "Collapsed dual clock renders primary and secondary time");
    check(/^\d{2}:\d{2}$/.test(primary?.textContent ?? "") && /^\d{2}:\d{2}$/.test(secondary?.textContent ?? ""), "Both collapsed times use 24-hour HH:mm");
    check(Boolean(dayBadge && /^[+-]\d+$/.test(dayBadge.textContent ?? "")), `Cross-day badge renders (${dayBadge?.textContent})`);
    const island = document.querySelector<HTMLElement>(".island")!;
    const islandBox = island.getBoundingClientRect();
    const groupBox = group!.getBoundingClientRect();
    check(groupBox.left >= islandBox.left && groupBox.right <= islandBox.right && groupBox.height <= islandBox.height, "Dual clock fits inside collapsed island without overflow");
    const weatherBox = document.querySelector(".collapsed-weather")?.getBoundingClientRect();
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).collapsedAutoWidthMax === 275
      && weatherBox && weatherBox.right <= islandBox.right && groupBox.right <= weatherBox.left
      && groupBox.top < weatherBox.bottom && weatherBox.top < groupBox.bottom,
      "The default 275px auto range shows both clocks and weather on one row without overlap");
    await act(async () => { setClockWeatherSettings({ showSecondaryClock: false }); });
    await settle(350);
    check(island.offsetWidth <= 275 && !document.querySelector(".collapsed-clock__secondary")
      && document.querySelector(".collapsed-weather"), "Turning off the second time zone restores the 275px bound");
    await act(async () => { setClockWeatherSettings({ showSecondaryClock: true }); });

    // 2. Narrow manual width degradation: secondary hides first -> weather -> primary
    const activeSlot = (selector: string) => document.querySelector(`.island__status-slot:not([data-collapsed-presence=leaving]) ${selector}`);
    await patchSettings({ collapsedAutoWidth: false, collapsedWidth: 260 });
    await settle(250);
    check(activeSlot(".collapsed-clock") && !activeSlot(".collapsed-clock__secondary"), "Narrow 260px hides secondary clock first");
    await patchSettings({ collapsedWidth: 180 });
    await settle(250);
    check(activeSlot(".collapsed-clock") && !activeSlot(".collapsed-weather"), "Narrower 180px hides weather while keeping primary time");
    await patchSettings({ collapsedWidth: 160, islandFontPercent: 120 });
    await settle(250);
    check(!activeSlot(".collapsed-clock"), "Ultra-narrow 160px at 120% font hides primary time last");
    await patchSettings({ collapsedAutoWidth: true, collapsedWidth: 360, islandFontPercent: fontPercent });
    await settle(300);

    // 3. Click collapsed clock -> opens WorldClockPanel; slim top bar stays without worldClock icon
    await act(async () => { document.querySelector<HTMLButtonElement>(".island__clock-button")?.click(); });
    await settle(400);
    const panel = document.querySelector<HTMLElement>(".world-clock-panel");
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>(".world-clock-row")];
    check(Boolean(panel) && rows().length === 4, "Clicking collapsed clock opens WorldClockPanel with all 4 zones");
    check(!document.querySelector(".dot-button--worldClock"), "Top bar does not bloat with worldClock icon when collapsed clock is visible");
    const panelBody = document.querySelector<HTMLElement>(".world-clock-panel__body")!;
    check(panelBody.scrollHeight <= panelBody.clientHeight + 2, `WorldClockPanel height fits cleanly without unwanted scroll (${panelBody.scrollHeight}/${panelBody.clientHeight})`);

    // 4. One-click pin on a non-first row moves it to index 0 and updates collapsed bar
    const thirdLabel = rows()[2].querySelector(".world-clock-row__label")!.textContent!;
    await act(async () => { rows()[2].click(); });
    await settle(150);
    check(loadClockWeatherSettings().worldClocks[0].label === thirdLabel, "Clicking a world clock row pins it to index 0");
    check(rows()[0].classList.contains("world-clock-row--pinned"), "Pinned row reflects active state");
    await act(async () => { document.querySelector<HTMLButtonElement>(".island__collapse-target")?.click(); });
    await settle(350);
    check(document.querySelector(".collapsed-clock__label")?.textContent === thirdLabel, "Collapsed dual clock immediately reflects newly pinned zone");

    // 5. Fallback bar entry when collapsed clock is off while worldClocks exist
    await act(async () => { setClockWeatherSettings({ showClock: false }); });
    await act(async () => { document.querySelector<HTMLButtonElement>(".island__open-button")?.click(); });
    await settle(250);
    check(Boolean(document.querySelector(".dot-button--worldClock")), "Fallback icon appears in top bar when collapsed clock is off and worldClocks exist");

    // 6. Empty state & Manage jump to Settings
    await act(async () => { setClockWeatherSettings({ showClock: true, worldClocks: [] }); });
    await settle(200);
    await act(async () => { document.querySelector<HTMLButtonElement>(".island__collapse-target")?.click(); });
    await settle(250);
    check(island.offsetWidth <= 275 && !document.querySelector(".collapsed-clock__secondary"), "Empty worldClocks renders the single clock within 275px");
    await act(async () => { document.querySelector<HTMLButtonElement>(".island__clock-button")?.click(); });
    await settle(250);
    const addBtn = document.querySelector<HTMLButtonElement>(".world-clock-panel__add-btn");
    check(Boolean(addBtn), "Empty WorldClockPanel renders add-timezone guidance button");
    await act(async () => { addBtn!.click(); });
    const focusRaw = localStorage.getItem(SETTINGS_FOCUS_STORAGE_KEY);
    check(Boolean(focusRaw && JSON.parse(focusRaw).section === "clockWeather"), "Manage/Add button targets clockWeather settings section");

    // 7. Uninstall hides world clock & preserves stored zones
    await act(async () => { setClockWeatherSettings({ worldClocks: sampleClocks(false) }); });
    const savedBeforeUninstall = localStorage.getItem(CLOCK_WEATHER_KEY);
    await act(async () => { setNativePluginInstalled("clockWeather", false); });
    await settle(250);
    check(!document.querySelector(".world-clock-panel") && !document.querySelector(".dot-button--worldClock")
      && localStorage.getItem(CLOCK_WEATHER_KEY) === savedBeforeUninstall, "Uninstalling hides world clock UI while preserving settings");
    await act(async () => { setNativePluginInstalled("clockWeather", true); });

    // 8. Settings UI in narrow 560x420 viewport
    const previews: string[] = [];
    await act(async () => { setClockWeatherSettings({ worldClocks: [], showSecondaryClock: true }); });
    await act(async () => {
      root.render(<StrictMode><I18nProvider><SettingsHarness narrow onPreview={(m) => previews.push(m)} /></I18nProvider></StrictMode>);
    });
    await settle(200);
    const searchInput = () => document.querySelector<HTMLInputElement>(`input[aria-label="${t.searchAriaLabel}"]`)!;
    for (const q of ["纽约", "LDN", "Tokyo", "SG", "Pacific/Chatham"]) {
      await setInputValue(searchInput(), q);
      const firstResult = document.querySelector<HTMLButtonElement>(".world-clock-settings__result-btn:not(:disabled)");
      check(Boolean(firstResult), `Instant search finds result for "${q}"`);
      await act(async () => { firstResult!.click(); });
    }
    check(loadClockWeatherSettings().worldClocks.length === 5 && searchInput().disabled, "5-zone cap disables adding a 6th zone");
    check(document.querySelector(".world-clock-settings__note")?.textContent === t.limitReached(5), "Limit notice explains the 5-zone cap");

    // Rename, pin, move, remove, toggle preview, narrow overflow check
    const labelInput = document.querySelector<HTMLInputElement>(".world-clock-settings__label-input")!;
    await setInputValue(labelInput, "美东总部1234567890");
    await act(async () => { labelInput.blur(); });
    check(loadClockWeatherSettings().worldClocks[0].label === "美东总部12345678", "Inline rename trims and caps label to 12 chars");

    const shell = document.querySelector<HTMLElement>(".settings-shot-shell")!;
    check(shell.scrollWidth <= shell.clientWidth, `Settings section fits narrow 560px window (${shell.scrollWidth}/${shell.clientWidth})`);
    check(previews.includes("collapsed"), "World clock edits trigger collapsed island preview");

    results.textContent = messages.join("\n");
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    results.textContent = `${messages.join("\n")}\nFAIL ${error instanceof Error ? error.stack ?? error.message : String(error)}`;
    document.documentElement.dataset.testResult = "failed";
  }
}
