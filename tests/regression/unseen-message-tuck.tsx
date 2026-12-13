// Real IslandApp with native message, foreground and hover events mocked at the IPC boundary.
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import type { IslandSettings } from "../../src/features/appearance/types";
import type { IslandInteraction } from "../../src/windows/island/api";
import { ISLAND_HOVER_CHANGED_EVENT, FOREGROUND_FULLSCREEN_CHANGED_EVENT } from "../../src/windows/island/api";
import { TOUR_CLIPBOARD, tourMediaState } from "./islandTourMocks";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const backup = Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-"));
const clear = () => Object.keys(localStorage).filter((key) => key.startsWith("fly-island-")).forEach((key) => localStorage.removeItem(key));
const restore = () => { clear(); for (const [key, value] of backup) localStorage.setItem(key, value); };
clear();
window.addEventListener("beforeunload", restore);
localStorage.setItem(LOCALE_STORAGE_KEY, "en");
localStorage.setItem("fly-island-qq-notification-access-requested", "true");
localStorage.setItem("fly-island-settings", JSON.stringify({
  autoTuck: false, browserAutoTuck: true, keepVisibleWhileUnseenMessages: true,
  tuckStyle: "line", messagePreviewSeconds: 3, messageAutoExpand: false, revealOnMessage: true,
  expandTrigger: "click", browserAutoTuckDelaySeconds: 0, hoverCollapseDelayMs: 0, autoCollapseSeconds: 0,
  gameDoNotDisturb: true, gameAutoTuck: true, gameShowNotices: false,
  material: "classic", collapsedAutoWidth: false, topEdgeShoulders: false,
  agentStatusEnabled: false, musicEnabled: false, translationEnabled: false, shelfEnabled: false,
} satisfies Partial<IslandSettings>));

let revision = 0;
let interaction: Partial<IslandInteraction> = {};
const diagnostics: { name: string; fields: { reason?: string } }[] = [];
const qq = (items: { id: string; title: string; body: string; createdAt: number }[] = []) =>
  ({ revision: ++revision, enabled: true, status: "listening", items, error: null });
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  switch (command) {
    case "set_qq_notifications_enabled": case "get_qq_notification_state": case "dismiss_qq_contact": return qq();
    case "set_wechat_reminders_enabled": return { revision: ++revision, enabled: true, status: "listening", pending: false, lastAttentionAt: null, error: null, previewEnabled: false, previewStatus: "off", hideMinimizedTaskbar: false, messages: [] };
    case "get_qq_mail_state": case "get_file_shelf_items": case "list_agent_sessions": case "agent_sessions_in_front": case "agent_approval_pending": return [];
    case "get_notification_capture_config": return { enabled: false, captureSound: "off", apps: [] };
    case "get_captured_notifications": case "get_notification_history": case "list_notification_app_entries": return [];
    case "get_clipboard_history": return { ...TOUR_CLIPBOARD, settings: { ...TOUR_CLIPBOARD.settings, enabled: false }, items: [] };
    case "get_file_shelf": return { items: [] };
    case "get_agent_status": return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: "idle", updatedAt: 0 }, updatedAt: 0, statusPath: "" };
    case "get_media_state": return tourMediaState("none");
    case "get_foreground_fullscreen": return { active: false, onIslandMonitor: false, browserOnIslandMonitor: true };
    case "set_island_interaction": interaction = args as IslandInteraction; return "disabled";
    case "record_diagnostic": diagnostics.push(args.diagnostic as typeof diagnostics[number]); return null;
    case "plugin:window|is_visible": case "get_island_top_attachment": return true;
    case "updater_configured": return false;
    default: return null;
  }
}, { shouldMockEvents: true });
mockWindows("main");
const { IslandApp } = await import("../../src/windows/island/IslandApp");
const root = createRoot(document.getElementById("root")!);
const results = document.getElementById("results")!;
const lines: string[] = [];
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  lines.push(`PASS ${message}`);
};
const wait = (ms: number) => act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, ms)); });
async function until(predicate: () => unknown, message: string, timeout = 6000) {
  const deadline = performance.now() + timeout;
  while (!predicate() && performance.now() < deadline) await wait(50);
  check(predicate(), message);
}
const island = () => document.querySelector<HTMLElement>(".island")!;
const tucked = () => island()?.classList.contains("island--tucked");
const breathing = () => island()?.classList.contains("island--unseen-breathing");
const preview = () => Boolean(island()?.querySelector(".island__summary-layer:not([aria-hidden=true]) .island-message-preview"));
const settledLine = () => tucked() && !island().classList.contains("island--tucking-line");
const hover = (inside: boolean) => act(async () => { await emit(ISLAND_HOVER_CHANGED_EVENT, inside); });
const foreground = (active: boolean, browser: boolean) => act(async () => {
  await emit(FOREGROUND_FULLSCREEN_CHANGED_EVENT, { active, onIslandMonitor: active, browserOnIslandMonitor: browser });
});
const patch = (settings: Partial<IslandSettings>) => act(async () => {
  const value = JSON.stringify({ ...JSON.parse(localStorage.getItem("fly-island-settings")!), ...settings });
  localStorage.setItem("fly-island-settings", value);
  window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings", newValue: value }));
});
const notify = (title: string) => act(async () => {
  const id = `q-${revision + 1}`;
  await emit("qq-notifications-changed", { snapshot: qq([{ id, title, body: "A test message", createdAt: Date.now() }]), newestId: id, windowVisible: true });
});
const click = (selector: string) => act(async () => { island().querySelector<HTMLElement>(selector)!.click(); });
const manualTuck = () => act(async () => { island().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })); });
const geometry = () => {
  const css = getComputedStyle(island());
  return [css.width, css.height, css.backgroundColor, css.borderRadius, css.transform, css.boxShadow].join("|");
};

try {
  await act(async () => root.render(<StrictMode><I18nProvider><IslandApp /></I18nProvider></StrictMode>));
  await until(settledLine, "browser initially tucks to the line");
  check(!breathing() && getComputedStyle(island()).opacity === "1", "no unseen messages: ordinary line");
  const normalGeometry = geometry();
  await notify("First");
  await until(() => !tucked() && preview(), "a new message reveals the browser-tucked island");
  await until(() => !preview(), "the preview expires");
  await hover(false);
  await wait(700);
  check(!tucked() && !breathing() && interaction.isTucked === false, "unseen hold prevents both browser re-tuck paths after expiry");
  check(diagnostics.some((diagnostic) => diagnostic.name === "tuck_blocked" && diagnostic.fields.reason === "keep_visible_unseen_message"),
    "unseen hold emits its diagnostic reason");
  await hover(true);
  await hover(false);
  await until(settledLine, "after native hover and departure, browser auto-tuck resumes");
  check(!breathing(), "the same preview cannot mark itself unseen again");

  await patch({ keepVisibleWhileUnseenMessages: false });
  await notify("Second");
  await until(() => !tucked() && preview(), "normal preview still reveals with the hold off");
  await until(() => settledLine() && breathing(), "after the preview, the line breathes for the unseen message");
  check(geometry() === normalGeometry, "breathing does not change the line geometry, colour, roundness or shadow");
  const css = getComputedStyle(island());
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    check(css.animationName === "none" && css.opacity === "0.55", "reduced motion uses the static 0.55 opacity");
  } else {
    const animation = island().getAnimations().find((a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName === "island-unseen-breathe");
    check(animation && css.animationDuration === "3s" && css.animationTimingFunction === "ease-in-out"
      && css.animationIterationCount === "infinite" && css.willChange === "opacity", "the line uses the specified compositor-only animation");
    animation!.pause();
    for (const [time, value] of [[0, 1], [1500, 0.3], [3000, 1]]) {
      animation!.currentTime = time;
      await wait(50);
      check(Math.abs(Number(getComputedStyle(island()).opacity) - value) < 0.01, `opacity at ${time} ms is ${value}`);
    }
    animation!.play();
    await patch({ unseenBreatheSeconds: 1.5 });
    check(getComputedStyle(island()).animationDuration === "1.5s", "custom breathing cycle updates the animation duration");
    await patch({ unseenBreatheSeconds: 3 });
  }
  await patch({ breatheTuckedLineForUnseen: false });
  check(tucked() && !breathing() && getComputedStyle(island()).opacity === "1", "turning the reminder off restores the full line immediately");
  await patch({ breatheTuckedLineForUnseen: true });
  check(breathing(), "turning the reminder back on while still unseen resumes breathing");
  await hover(true);
  check(!breathing(), "native hover over the tucked line immediately clears unseen");
  await hover(false);
  await until(settledLine, "browser tucks again after viewing");
  check(!breathing() && getComputedStyle(island()).opacity === "1", "viewed messages leave the normal bright line");

  await patch({ keepVisibleWhileUnseenMessages: true });
  await foreground(true, true);
  await notify("While gaming");
  await wait(200);
  check(tucked() && !preview() && !breathing(), "game mode records silently without revealing or breathing");
  await foreground(false, true);
  await until(() => !tucked(), "leaving game mode applies the unseen hold to the tucked island");
  check(!preview(), "no expired or suppressed preview is replayed");
  await hover(true); await hover(false);
  await until(settledLine, "clearing a game-time arrival restores browser auto-tuck");

  await patch({ browserAutoTuck: false });
  await until(() => !tucked(), "disabling browser auto-tuck releases its tuck");
  await manualTuck();
  await until(settledLine, "manual tuck is available without either automatic tuck");
  await notify("Manual");
  await until(() => !tucked() && preview(), "manual tucks retain the normal message preview even with the hold on");
  await until(() => settledLine() && breathing(), "manual tucks retract after the preview even with the hold on");
  await patch({ tuckStyle: "edge" });
  check(tucked() && !breathing(), "edge tuck is never animated by the message reminder");
  await patch({ tuckStyle: "hidden" });
  check(tucked() && !breathing(), "hidden tuck is never made visible by the message reminder");
  await patch({ tuckStyle: "line" });
  await hover(true); await hover(false);
  // Manual minimize peeks and retracts; after viewing, a new arrival may still show its normal preview.
  await until(settledLine, "manual tuck returns after the hover");
  check(!breathing(), "manual line stops breathing once viewed");
  await notify("Click to view");
  await until(() => !tucked() && preview(), "manual tuck retains normal message peeks");
  await click(".island__open-button");
  await until(settledLine, "clicking the preview returns the manual peek to the line");
  check(!breathing(), "preview activation counts as viewing without a hover event");

  await click(".island__open-button");
  await until(() => island().classList.contains("island--expanded"), "opening the island releases the previous manual tuck");
  await patch({ autoTuck: true, tuckDelaySeconds: 3, autoTuckRetractDelayMs: 300 });
  await click(".island__collapse-target");
  await until(settledLine, "idle timer tucks the island automatically");
  await notify("Idle");
  await until(() => !tucked() && preview(), "idle tuck peeks for an incoming message");
  await until(() => !preview(), "idle preview expires");
  await wait(3300);
  check(!tucked(), "unseen hold pauses both idle countdown and peek retraction");
  await hover(true); await hover(false);
  await until(settledLine, "idle peek retracts after viewing");
  check(!breathing(), "viewing an idle peek clears the marker");

  await patch({ autoTuck: false });
  await until(() => !tucked(), "disabling idle auto-tuck reveals its own tuck");
  await notify("Expand to view");
  await until(() => preview(), "a collapsed island receives another preview");
  await until(() => !preview(), "the new preview expires unseen");
  await click(".island__open-button");
  await until(() => island().classList.contains("island--expanded"), "opening a panel counts as viewing");
  await click(".island__collapse-target");
  await manualTuck();
  await until(settledLine, "the island can still be tucked by hand");
  check(!breathing(), "expanding clears unseen without a native hover event");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  lines.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
} finally {
  await act(async () => root.unmount());
  restore();
  results.textContent = lines.join("\n");
}
