import { act } from "react";
import { createRoot } from "react-dom/client";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings";
import { useIslandNotices } from "../../src/windows/island/useIslandNotices";
import { refreshPlugins } from "../../src/features/plugins/usePlugins";
import type { PluginNotification } from "../../src/features/plugins/api";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
let seconds = 10;
let now = 1000;
let revision = 0;
let notice!: ReturnType<typeof useIslandNotices>;
let quiet = false;
let tucked = false;
let autoExpand = false;
let gameShowNotices = false;
let batteryNotice: PluginNotification | null = null;
const pluginKeys = ["fly-island-native-plugins", "fly-island-native-plugins-disabled", "fly-island-office-im-enabled", "fly-island-telegram-notifications-enabled"];
const originalPluginKeys = pluginKeys.map((key) => localStorage.getItem(key));
["[\"dingtalk\",\"telegram\"]", "[]", "{\"dingtalk\":true}", "true"].forEach((value, i) => localStorage.setItem(pluginKeys[i], value));
const calls: string[] = [];
const realNow = Date.now;
const realTimeout = window.setTimeout;
const realClear = window.clearTimeout;
const timers = new Map<number, { at: number; callback: () => void }>();
let timerId = 0;
Date.now = () => now;
window.setTimeout = ((callback: () => void, delay = 0) => {
  if (delay <= 0) return realTimeout(callback, delay);
  const id = --timerId;
  timers.set(id, { at: now + delay, callback });
  return id;
}) as typeof window.setTimeout;
window.clearTimeout = (id) => { if (id !== undefined) timers.delete(id as number); realClear(id); };
const wechat = (pending = false) => ({ revision: ++revision, enabled: true, status: "listening", pending,
  lastAttentionAt: pending ? now : null, error: null, previewEnabled: false, previewStatus: "off", hideMinimizedTaskbar: false, messages: [] });
const mail = (id = "") => ({ revision: ++revision, email: "test@qq.com", configured: true, enabled: true, syncing: false,
  status: "connected", unreadCount: id ? 1 : 0, items: id ? [{ id, uid: revision, sender: "Mail", subject: id, receivedAt: now, unread: true }] : [], lastSyncedAt: now, error: null });
const office = (pending = false) => {
  const off = { enabled: false, status: "disabled", pending: false, lastAttentionAt: null, error: null };
  return { revision: ++revision, dingtalk: { ...off, enabled: true, status: "listening", pending, lastAttentionAt: pending ? now : null }, feishu: off, wecom: off };
};
const telegram = (id = "") => ({ revision: ++revision, enabled: true, status: "listening", error: null,
  items: id ? [{ id, title: "Telegram", body: "test", createdAt: now }] : [] });
mockIPC((command) => {
  calls.push(command);
  if (command === "set_qq_notifications_enabled") return { revision: ++revision, enabled: true, status: "listening", items: [], error: null };
  if (command === "set_wechat_reminders_enabled") return wechat();
  if (command === "get_qq_mail_state") return [mail()];
  if (command === "get_office_im_state" || command === "set_office_im_enabled") return office();
  if (command === "get_telegram_notification_state" || command === "set_telegram_notifications_enabled") return telegram();
  if (command === "request_qq_notification_access") return "allowed";
  if (command === "get_plugins") return { registry: { developerMode: false, indexUrl: "", installed: { "wireless-battery": { enabled: true, manifest: { id: "wireless-battery" } } } }, live: { "wireless-battery": { status: "running", quota: [], sessions: [], notifications: batteryNotice ? [batteryNotice] : [] } } };
  return null;
}, { shouldMockEvents: true });
function Fixture() {
  notice = useIslandNotices({ ...DEFAULT_SETTINGS, messagePreviewSeconds: seconds, messageAutoExpand: autoExpand,
    messageExpandSeconds: 12, gameShowNotices, gameNoticeSeconds: 2, revealOnMessage: false }, { mode: "collapsed", isTucked: tucked, quiet });
  return <div>{notice.qqNotifications.preview?.title}{notice.wechatReminders.preview?.source}{notice.qqMail.preview?.subject}<span className="message-notice" data-battery-reading>{notice.preview?.body}</span></div>;
}
const root = createRoot(document.getElementById("root")!);
const render = () => act(async () => root.render(<I18nProvider><Fixture /></I18nProvider>));
async function notify(source?: "qq" | "wechat" | "mail") {
  await act(async () => {
    if (!source || source === "qq") await emit("qq-notifications-changed", { snapshot: { revision: ++revision, enabled: true, status: "listening", items: [{ id: String(now), title: "QQ", body: "test", createdAt: now }], error: null }, newestId: String(now), windowVisible: true });
    if (!source || source === "wechat") await emit("wechat-reminder-changed", { snapshot: wechat(true), windowVisible: true });
    if (!source || source === "mail") await emit("qq-mail-changed", { snapshot: mail(String(now)), newestId: String(now), windowVisible: true });
  });
}
const shown = () => [!!notice.qqNotifications.preview, !!notice.wechatReminders.preview, !!notice.qqMail.preview];
async function advance(ms: number) {
  now += ms;
  await act(async () => {
    for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.callback(); }
  });
}
const checks: string[] = [];
const check = (value: unknown, text: string) => { if (!value) throw new Error(text); checks.push(`PASS ${text}`); };
try {
  await render();
  await notify();
  check(shown().every(Boolean), "all three sources accept a preview");
  check(notice.hasUnseenMessages, "a new preview marks an unseen message");
  await advance(5000);
  check(shown().every(Boolean), "ten-second previews remain after the old five-second deadline");
  await advance(4999);
  check(shown().every(Boolean), "all sources remain until ten seconds");
  await advance(1);
  check(shown().every(value => !value), "all sources restore other content at ten seconds");
  check(notice.hasUnseenMessages, "expiry does not imply viewing");
  await act(async () => notice.markMessagesSeen());
  check(!notice.hasUnseenMessages, "viewing clears the marker");
  await advance(1);
  await notify();
  await advance(9000);
  await notify();
  await advance(9000);
  await notify();
  await advance(2000);
  check(!notice.qqNotifications.preview && !notice.qqMail.preview && !!notice.wechatReminders.preview,
    "QQ and mail stop at twice the duration while WeChat restarts per reminder");
  const connectionCount = calls.length;
  seconds = 3;
  await render();
  check(calls.length === connectionCount, "editing duration does not reconnect clients");
  await notify();
  await advance(3000);
  check(shown().every(value => !value), "all sources use the new duration on their next notification");
  autoExpand = true;
  await render(); await notify(); await advance(11_999);
  check(shown().every(Boolean), "adaptive notices use their own longer duration");
  await advance(1);
  check(shown().every(value => !value), "adaptive notices end at their own deadline");
  // The cursor on the island keeps the preview past its seconds; leaving lets it go.
  await act(async () => { await emit("island-hover-changed", true); });
  await advance(1); await notify(); await advance(12_000);
  check(!notice.qqNotifications.preview && notice.preview !== null && notice.hasMessagePreview, "hovered preview stays past its seconds");
  await act(async () => { await emit("island-hover-changed", false); });
  check(notice.preview === null && !notice.hasMessagePreview, "the kept preview goes once the cursor leaves");
  quiet = true; tucked = true;
  await render();
  const silentArrival = async (source: string, arrive: () => Promise<void>) => {
    await act(async () => notice.markMessagesSeen());
    await advance(5);
    await arrive();
    check(!notice.hasMessagePreview && notice.preview === null && notice.hasUnseenMessages, `${source}: quiet mode hides the preview but records the arrival`);
  };
  for (const source of ["qq", "wechat", "mail"] as const) await silentArrival(source, () => notify(source));
  await silentArrival("DingTalk", () => act(async () => { await emit("office-im-changed", office(true)); }));
  await silentArrival("Telegram", () => act(async () => { await emit("telegram-notifications-changed", { snapshot: telegram(String(now)), newestId: String(now) }); }));
  await silentArrival("Plugin", () => act(async () => {
    batteryNotice = { id: "quiet-plugin", sourceId: "test", appName: "Plugin", icon: "plugin", title: "Test", body: "test", receivedAt: now, action: null };
    await refreshPlugins();
  }));
  batteryNotice = null;
  await act(async () => { await refreshPlugins(); });
  gameShowNotices = true;
  // A new reminder carries a new time; the blocked one above had the same lastAttentionAt.
  await advance(1); await render(); await notify(); await advance(1_999);
  check(shown().every(Boolean), "game notices work while tucked even with normal reveal disabled ");
  await advance(1);
  check(shown().every(value => !value), "game notices use their independent two-second duration");
  quiet = false; tucked = false; autoExpand = false;
  await render();
  const battery = async (id: string) => {
    now += 1;
    batteryNotice = { id, sourceId: "battery", appName: "Wireless Battery", icon: "plugin", title: "Low battery", body: "Mouse: 15%", receivedAt: now, action: `ack-low-battery:${id}` };
    await act(async () => { await refreshPlugins(); });
    check(notice.preview?.source === "plugin", "battery notification enters the real island message pipeline");
    batteryNotice = { ...batteryNotice, action: `shown-low-battery:${id}` };
    await act(async () => { await refreshPlugins(); });
  };
  await battery("low-battery-hover");
  await act(async () => { await emit("island-hover-changed", true); });
  await advance(8000);
  check(notice.preview?.source === "plugin" && notice.hasMessagePreview, "hover keeps a confirmed battery notice past its timeout");
  await act(async () => { await emit("island-hover-changed", false); });
  check(notice.preview === null && !notice.hasMessagePreview, "leaving releases the held battery notice without replay");
  await battery("low-battery-selection");
  const selection = window.getSelection()!;
  const range = document.createRange();
  range.selectNodeContents(document.querySelector("[data-battery-reading]")!);
  selection.removeAllRanges(); selection.addRange(range);
  await advance(8000);
  check(notice.preview?.source === "plugin" && notice.hasMessagePreview, "selected battery text keeps the notice and suppresses hover expansion");
  selection.removeAllRanges();
  await render();
  check(notice.preview === null, "clearing the selection releases the timed-out battery notice");
  await battery("low-battery-withdrawn");
  await act(async () => { await emit("island-hover-changed", true); });
  await advance(8000);
  batteryNotice = null;
  await act(async () => { await refreshPlugins(); });
  check(notice.preview === null, "withdrawn or disabled plugin notices cannot stay held indefinitely");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  checks.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
} finally {
  await act(async () => root.unmount());
  Date.now = realNow;
  window.setTimeout = realTimeout;
  window.clearTimeout = realClear;
  pluginKeys.forEach((key, i) => originalPluginKeys[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, originalPluginKeys[i]!));
  document.getElementById("results")!.textContent = checks.join("\n");
}
