import { act } from "react";
import { TRANSLATIONS } from "../../src/i18n";

export async function checkNotificationAppDropdown(panel: HTMLElement, check: (ok: unknown, message: string) => void) {
  const t = TRANSLATIONS["zh-CN"].settings.messageSources;
  const toggle = [...panel.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent === t.captureEnable)!;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 200));
  await act(wait);
  await act(async () => toggle.click());
  // Also cover a short embedded scroll pane on the runner's taller desktop viewport.
  const previousMaxHeight = panel.style.maxHeight;
  panel.style.maxHeight = "220px";
  const trigger = panel.querySelector<HTMLButtonElement>(`button[aria-label="${t.captureAdd}"]`)!;
  await act(async () => trigger.scrollIntoView({ block: "end" }));
  await act(async () => { trigger.focus({ preventScroll: true }); trigger.click(); await wait(); });
  const menu = panel.querySelector<HTMLElement>(`[role=listbox][aria-label="${t.captureAdd}"]`)!;
  const bounds = panel.getBoundingClientRect(), list = menu.getBoundingClientRect();
  check(list.left >= bounds.left && list.right <= bounds.right && list.top >= bounds.top && list.bottom <= bounds.bottom,
    "Notification app menu fits the scroll pane in both axes beside the sidebar");
  check(menu.hasAttribute("data-above") && list.bottom <= trigger.getBoundingClientRect().top,
    "Notification app menu opens above a trigger near the bottom of the scroll pane");
  check(list.height < 232, "Available height in a short scroll pane caps the menu below its default maximum");
  check(menu.scrollHeight > menu.clientHeight, "Notification app menu scrolls to show all apps");
  const longOption = menu.querySelector<HTMLElement>("[data-value='example.long'] span")!;
  check(getComputedStyle(longOption).whiteSpace === "normal" && longOption.scrollWidth <= longOption.clientWidth
    && longOption.getBoundingClientRect().height > Number.parseFloat(getComputedStyle(longOption).fontSize) * 2,
  "Long app names wrap inside the menu rather than clipping");
  const panelScroll = panel.scrollTop;
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  check(menu.scrollTop > 0 && panel.scrollTop === panelScroll,
    "Keyboard navigation scrolls the menu alone, never the surrounding settings pane (#177)");
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  check(panel.querySelector(".notification-capture__app")?.textContent?.includes("App 12"),
    "The app menu keeps keyboard selection working after repositioning");
  await act(async () => panel.querySelector<HTMLButtonElement>(`.notification-capture__app [aria-label="${t.captureRemove}"]`)!.click());
  await act(async () => toggle.click());
  panel.style.maxHeight = previousMaxHeight;
}
