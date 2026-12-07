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
function Harness() {
  const notices = usePluginNotifications();
  const preview = useDeferredBatteryNotice(notices, allowed && !occupied && !cards, 1.8);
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
const wait = (ms = 100) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
try {
  await render(); await wait();
  check(attempts.length === 0 && !fixture.textContent, "Quiet mode neither displays nor confirms the discovered event");
  allowed = true; occupied = true;
  await render(); await wait();
  check(attempts.length === 0, "An occupied message slot cannot consume the battery reminder");
  occupied = false; painted = false;
  await render(); await wait();
  check(attempts.length === 0, "Preparing a preview without rendering it sends no receipt");
  painted = true;
  await render(); await wait();
  check(attempts.length === 1 && event?.action?.startsWith("shown-low-battery:"), "A ten-minute-old pending event is confirmed only after its visible frames");
  check(fixture.textContent?.includes("Mouse: 15%"), "Acknowledgement keeps the current notice visible for its display duration");
  check(!ordinaryPreview, "Acknowledged and pending receipt notices never replay through the ordinary plugin preview");
  await wait(1900);
  check(attempts.length === 1 && !fixture.textContent, "Confirmed event does not replay after the preview expires");
  allowed = false;
  event = notice("withdrawn");
  await render(); await wait();
  event = null;
  await render();
  allowed = true;
  await render(); await wait();
  check(attempts.length === 1 && !fixture.textContent, "Recovery while quiet withdraws the pending reminder without confirmation");
  event = notice("retry"); failures = 1;
  await render(); await wait(1250);
  check(attempts.length === 3 && event.action?.startsWith("shown-low-battery:"), "A failed durable receipt retries while the reminder remains visible");
  allowed = false;
  event = notice("uninstalled");
  await render();
  active = false; allowed = true;
  await render(); await wait();
  check(attempts.length === 3 && !fixture.textContent, "Disabled plugin cannot deliver a queued event");
  active = true; cards = true;
  event = notice("card");
  await render(); await wait();
  check(attempts.length === 3, "A message card below the visible scroll area does not confirm delivery");
  fixture.scrollTop = fixture.scrollHeight;
  await wait(150);
  await wait(100);
  check(attempts.length === 3, "A retained message page cannot confirm delivery while the island is collapsed");
  cardOpen = true;
  fixture.style.opacity = "0";
  await render(); await wait(150);
  check(attempts.length === 3, "An opacity-hidden card cannot confirm delivery");
  fixture.style.opacity = "1";
  await wait(250);
  check(attempts.length === 4 && event.action?.startsWith("shown-low-battery:"), `A message card confirms delivery after entering the visible area (${attempts.length}, ${event.action}; ${fixture.scrollTop}/${fixture.scrollHeight}; ${fixture.lastElementChild?.getBoundingClientRect().top})`);
  history = [{ ...event }];
  cards = false;
  event = { ...notice("headset"), body: "Headset: 10%" };
  await render(); await wait();
  check(attempts.length === 5 && fixture.textContent?.includes("Headset: 10%"), "A later device receives its own preview while the previous event remains in the snapshot");
  check(!ordinaryPreview && attempts.filter((action) => action.endsWith(history[0].id)).length === 1, "Retained confirmed history neither replays nor sends another receipt");
  messageList = true;
  await render(); await wait();
  check(fixture.textContent?.includes("Mouse: 15%") && fixture.textContent.includes("Headset: 10%"), "The real Messages panel retains both device notifications");
  event = null;
  await render(); await wait();
  check(fixture.textContent?.includes("Mouse: 15%") && !fixture.textContent.includes("Headset: 10%"), "Removing the newer event leaves the earlier device notification intact");
  await act(async () => root.unmount());
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  messages.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
}
document.getElementById("results")!.textContent = messages.join("\n");
