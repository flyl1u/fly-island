import { act } from "react";
import { TRANSLATIONS } from "../../src/i18n";

export async function checkNotificationAppDropdown(panel: HTMLElement, check: (ok: unknown, message: string) => void) {
  const t = TRANSLATIONS["zh-CN"].settings.messageSources;
  const toggle = [...panel.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent === t.captureEnable)!;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 200));
  await act(wait);
  await act(async () => toggle.click());
  const trigger = panel.querySelector<HTMLButtonElement>(`button[aria-label="${t.captureAdd}"]`)!;
  await act(async () => trigger.scrollIntoView({ block: "end" }));
  await act(async () => { trigger.focus(); trigger.click(); await wait(); });
  const menu = panel.querySelector<HTMLElement>(`[role=listbox][aria-label="${t.captureAdd}"]`)!;
  const bounds = panel.getBoundingClientRect(), list = menu.getBoundingClientRect();
  check(list.left >= bounds.left && list.right <= bounds.right && list.top >= bounds.top && list.bottom <= bounds.bottom,
    "Notification app menu fits the scroll pane in both axes beside the sidebar");
  check(menu.scrollHeight > menu.clientHeight, "Notification app menu scrolls to show all apps");
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  check(panel.querySelector(".notification-capture__app")?.textContent?.includes("App 12"),
    "The app menu keeps keyboard selection working after repositioning");
  await act(async () => panel.querySelector<HTMLButtonElement>(`.notification-capture__app [aria-label="${t.captureRemove}"]`)!.click());
  await act(async () => toggle.click());
}
