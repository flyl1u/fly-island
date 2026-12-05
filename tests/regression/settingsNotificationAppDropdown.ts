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
  const options = [...menu.querySelectorAll<HTMLElement>("[role=option]")];
  check(options.every((option) => option.textContent?.trim()) && options.some((option) => option.textContent === "example.legacy"),
    "Notification app menu replaces blank labels with the app ID and omits invalid entries");
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  check(panel.querySelector(".notification-capture__app")?.textContent?.includes("App 12"),
    "The app menu keeps keyboard selection working after repositioning");
  await act(async () => panel.querySelector<HTMLButtonElement>(`.notification-capture__app [aria-label="${t.captureRemove}"]`)!.click());

  const selectSound = panel.querySelector<HTMLButtonElement>(`button[aria-label="${t.captureSoundMode}"]`)!;
  const preview = [...panel.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t.captureSoundPreview)!;
  check(selectSound.textContent === t.captureSoundAgent && !preview.disabled, "A blank legacy sound setting displays an audible default");
  const play = HTMLMediaElement.prototype.play;
  const clips: string[] = [];
  try {
    HTMLMediaElement.prototype.play = function () { clips.push(this.src); return Promise.resolve(); };
    await act(async () => preview.click());
    check(clips.length === 1 && clips[0].includes("complete.wav"), "Preview plays the bundled sound with the default selection");
    const chooseSound = async (mode: string) => {
      await act(async () => selectSound.click());
      const choices = [...panel.querySelectorAll<HTMLElement>("[role=option]")];
      check(choices.every((option) => option.textContent?.trim()), "Every capture sound choice has a visible label");
      await act(async () => choices.find((option) => option.dataset.value === mode)!.click());
    };
    await chooseSound("custom");
    await act(async () => preview.click());
    check(Number(clips.length) === 2 && clips[1] === clips[0], "Preview falls back to the bundled sound when the upload is missing");
    await chooseSound("off");
    check(preview.disabled, "Explicitly turning off the sound disables preview");
  } finally {
    HTMLMediaElement.prototype.play = play;
  }
  await act(async () => toggle.click());
}
