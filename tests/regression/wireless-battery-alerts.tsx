import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { refreshPlugins } from "../../src/features/plugins/usePlugins";
import { useDeferredBatteryNotice } from "../../src/features/messages/useDeferredBatteryNotice";
import { usePluginNotifications, usePluginPreview, type OwnedNotification } from "../../src/features/messages/pluginNotifications";
import { usePluginNoticeReceipt } from "../../src/features/messages/usePluginNoticeReceipt";
import { PluginNotificationCard } from "../../src/features/messages/PluginNotificationCard";
import { PluginMessagesPanel } from "../../src/features/messages/PluginMessagesPanel";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, new URLSearchParams(location.search).get("lang") === "en" ? "en" : "zh-CN");

// Control notice expiry and retry delays independently of runner/renderer speed. RAF and
// IntersectionObserver still run in the actual browser, so receipt visibility is not mocked.
const DISPLAY_MS = 1800;
const realNow = Date.now;
const realTimeout = window.setTimeout.bind(window);
const realClear = window.clearTimeout.bind(window);
let now = realNow();
let timerId = 0;
const timers = new Map<number, { at: number; callback: () => void }>();
Date.now = () => now;
window.setTimeout = ((callback: () => void, delay = 0) => {
  if (delay <= 0) return realTimeout(callback, delay);
  const id = --timerId;
  timers.set(id, { at: now + delay, callback });
  return id;
}) as typeof window.setTimeout;
window.clearTimeout = (id) => {
  if (id !== undefined && id < 0) timers.delete(id);
  else realClear(id);
};

const notice = (token: string): OwnedNotification => ({ pluginId: "wireless-battery", id: `low-battery-${token}`, sourceId: "battery", appName: "Wireless Battery", icon: "plugin", title: "Low battery", body: "Mouse: 15%", receivedAt: Date.now() - 600_000, action: `ack-low-battery:low-battery-${token}` });
let event: OwnedNotification | null = notice("first");
let history: OwnedNotification[] = [];
let active = true;
let failures = 0;
const attempts: string[] = [];
mockIPC((command, payload) => {
  if (command === "get_plugins") return structuredClone({ registry: { developerMode: false, indexUrl: "", installed: { "wireless-battery": { enabled: active, manifest: { id: "wireless-battery" } } } }, live: { "wireless-battery": { status: "running", notifications: event ? [event, ...history] : history, quota: [], sessions: [] } } });
  if (command === "run_plugin_action") {
    const action = String((payload as Record<string, unknown>).action);
    attempts.push(action);
    if (failures-- > 0) throw new Error("Persistence temporarily unavailable");
    if (!event || event.action !== action) throw new Error("Stale receipt");
    event.action = `shown-low-battery:${event.id}`;
    return true;
  }
  return null;
}, { shouldMockEvents: true });
let allowed = false;
let occupied = false;
let painted = true;
let cards = false;
let cardOpen = false;
let ordinaryPreview = false;
let messageList = false;
let prepared = false;
let observedAction: string | null | undefined;
function Harness() {
  const notices = usePluginNotifications();
  observedAction = notices.find((n) => n.id === event?.id)?.action;
  const preview = useDeferredBatteryNotice(notices, allowed && !occupied && !cards, DISPLAY_MS / 1000);
  prepared = Boolean(preview);
  ordinaryPreview = Boolean(usePluginPreview(notices, allowed));
  const visible = painted && allowed && !occupied && !cards ? preview : null;
  usePluginNoticeReceipt(visible?.pluginReceipt, Boolean(visible));
  return messageList ? <PluginMessagesPanel navigation={null} />
    : cards && event ? <><div style={{ height: 1200 }} /><PluginNotificationCard notice={{ ...event }} onError={() => {}} active={cardOpen} /></>
    : <div data-preview>{visible?.body}</div>;
}
const fixture = document.getElementById("fixture")!;
const root = createRoot(fixture);
const messages: string[] = [];
const check = (condition: unknown, label: string) => { if (!condition) throw new Error(label); messages.push(`PASS ${label}`); };
const render = () => act(async () => {
  await refreshPlugins();
  root.render(<StrictMode><I18nProvider><Harness /></I18nProvider></StrictMode>);
});
async function frames(count = 3) {
  for (let i = 0; i < count; i++) {
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
  }
}
async function until(predicate: () => unknown, label: string) {
  const deadline = performance.now() + 8000;
  while (!predicate()) {
    if (performance.now() >= deadline) throw new Error(label);
    await act(async () => { await new Promise<void>((resolve) => realTimeout(resolve, 20)); });
  }
}
async function advance(ms: number) {
  now += ms;
  await act(async () => {
    for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.callback(); }
  });
}
const timerDueIn = (ms: number) => [...timers.values()].some((timer) => timer.at === now + ms);
// Wait for the refreshed plugin snapshot, not just the mock action's mutation; a stale
// render could otherwise hide a genuine bug when acknowledging a notice.
const acknowledged = (count: number) => attempts.length === count && event?.action === `shown-low-battery:${event?.id}` && observedAction === event.action;
let passed = false;
try {
  await render(); await frames();
  check(attempts.length === 0 && !fixture.textContent, "Quiet mode neither displays nor confirms the discovered event");
  allowed = true; occupied = true;
  await render(); await frames();
  check(attempts.length === 0, "An occupied message slot cannot consume the battery reminder");
  occupied = false; painted = false;
  await render(); await frames();
  check(prepared && attempts.length === 0, "Preparing a preview without rendering it sends no receipt");
  const preparationMs = 100;
  await advance(preparationMs);
  painted = true;
  await render();
  await until(() => acknowledged(1), "The first visible receipt did not reach the plugin snapshot");
  check(acknowledged(1), "A ten-minute-old pending event is confirmed only after its visible frames");
  check(fixture.textContent?.includes("Mouse: 15%"), "Acknowledgement keeps the current notice visible for its display duration");
  check(!ordinaryPreview, "Acknowledged and pending receipt notices never replay through the ordinary plugin preview");
  await advance(DISPLAY_MS - preparationMs - 1);
  check(fixture.textContent?.includes("Mouse: 15%"), "The acknowledged notice remains visible until the last millisecond of its original duration");
  await advance(1); await frames();
  check(attempts.length === 1 && !fixture.textContent, "Confirmed event does not replay after the preview expires");
  allowed = false;
  event = notice("withdrawn");
  await render(); await frames();
  event = null;
  await render();
  allowed = true;
  await render(); await frames();
  check(attempts.length === 1 && !fixture.textContent, "Recovery while quiet withdraws the pending reminder without confirmation");
  event = notice("retry"); failures = 1;
  await render();
  await until(() => attempts.length >= 2 && timerDueIn(1000), "The failed receipt did not schedule a retry");
  await advance(999); await frames();
  check(attempts.length === 2 && fixture.textContent?.includes("Mouse: 15%"), "The failed receipt waits for its retry deadline while the notice remains visible");
  await advance(1);
  await until(() => acknowledged(3), "The retried receipt did not reach the plugin snapshot");
  check(acknowledged(3) && fixture.textContent?.includes("Mouse: 15%"), "A failed durable receipt retries while the reminder remains visible");
  allowed = false;
  event = notice("uninstalled");
  await render();
  active = false; allowed = true;
  await render(); await frames();
  check(attempts.length === 3 && !fixture.textContent, "Disabled plugin cannot deliver a queued event");
  active = true; cards = true; cardOpen = true;
  event = notice("card");
  await render(); await frames(4);
  check(attempts.length === 3 && fixture.lastElementChild!.getBoundingClientRect().top >= fixture.getBoundingClientRect().bottom,
    "A message card below the visible scroll area does not confirm delivery");
  cardOpen = false;
  await render();
  fixture.scrollTop = fixture.scrollHeight;
  await frames(4);
  check(attempts.length === 3, "A retained message page cannot confirm delivery while the island is collapsed");
  cardOpen = true;
  fixture.style.opacity = "0";
  await render();
  await until(() => attempts.length !== 3 || timerDueIn(100), "The intersecting hidden card did not reach the visibility check");
  check(attempts.length === 3, "An opacity-hidden card cannot confirm delivery");
  fixture.style.opacity = "1";
  await advance(100);
  await until(() => acknowledged(4), "The now-visible card did not confirm delivery");
  check(acknowledged(4), `A message card confirms delivery after entering the visible area (${attempts.length}, ${event.action}; ${fixture.scrollTop}/${fixture.scrollHeight}; ${fixture.lastElementChild?.getBoundingClientRect().top})`);
  history = [{ ...event }];
  cards = false;
  event = { ...notice("headset"), body: "Headset: 10%" };
  await render();
  await until(() => acknowledged(5), "The later device did not confirm its own receipt");
  check(acknowledged(5) && fixture.textContent?.includes("Headset: 10%"), "A later device receives its own preview while the previous event remains in the snapshot");
  check(!ordinaryPreview && attempts.filter((action) => action.endsWith(history[0].id)).length === 1, "Retained confirmed history neither replays nor sends another receipt");
  messageList = true;
  await render();
  check(fixture.textContent?.includes("Mouse: 15%") && fixture.textContent.includes("Headset: 10%"), "The real Messages panel retains both device notifications");
  event = null;
  await render();
  check(fixture.textContent?.includes("Mouse: 15%") && !fixture.textContent.includes("Headset: 10%"), "Removing the newer event leaves the earlier device notification intact");
  passed = true;
} catch (error) {
  messages.push(`FAIL ${String(error)}`);
} finally {
  await act(async () => root.unmount());
  Date.now = realNow;
  window.setTimeout = realTimeout;
  window.clearTimeout = realClear;
}
document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = passed ? "passed" : "failed";
