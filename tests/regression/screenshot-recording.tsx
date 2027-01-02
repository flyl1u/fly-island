import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider } from "../../src/i18n";
import { recordingText } from "../../src/i18n/sections/settings/recording";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import type { RecordingOptions, RecordingStatus } from "../../src/features/screenshot/recording/api";
import { armScreenshot, takeFrame } from "./screenshotArm";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
localStorage.setItem("fly-island-locale", "zh-CN");
localStorage.removeItem("fly-island-screenshot-settings");
localStorage.setItem("fly-island-settings", JSON.stringify({ shelfEnabled: true }));
localStorage.setItem("fly-island-detached-settings", "true");
localStorage.removeItem("fly-island-settings-focus");
mockWindows("screenshot");
mockConvertFileSrc("windows");
const t = recordingText("zh-CN");
const starts: RecordingOptions[] = [];
const controls: string[] = [];
const clipPayloads: Record<string, unknown>[] = [];
let clips = 0, resizes = 0, openedSettings = 0;
let selectedPath: string | null = null;
let saveFails = true;
const saves: Record<string, unknown>[] = [];
const copies: Record<string, unknown>[] = [];
mockIPC((command, payload) => {
  const data = payload as Record<string, unknown>;
  switch (command) {
    case "screenshot_frame": return takeFrame(payload);
    case "screenshot_fonts": return ["Segoe UI"];
    case "screenshot_recording_devices": return { hevc: true, microphones: [{ id: "mic-1", name: "USB Mic" }], folder: "C:/Videos/Fly Island" };
    case "screenshot_recording_clip": clips++; clipPayloads.push(data); return null;
    case "screenshot_recording_panel_size": resizes++; return null;
    case "screenshot_recording_start": starts.push(data.options as RecordingOptions); return null;
    case "screenshot_recording_control": controls.push(String(data.action)); return null;
    case "screenshot_recording_preview": return { path: "C:/cache/test.mp4", suggestedName: "FlyIsland_test" };
    case "plugin:dialog|save": return selectedPath;
    case "screenshot_recording_export":
      saves.push(data);
      if (saveFails) throw new Error("Disk error");
      return data.target;
    case "screenshot_recording_copy":
      copies.push(data);
      return { path: `C:/cache/staged/FlyIsland_test.${data.gif ? ((data.gif as { format?: string }).format === "apng" ? "apng" : "gif") : "mp4"}`, shelved: Boolean(data.addToShelf) };
    case "open_settings_window":
      openedSettings++;
      return null;
    default: return null;
  }
}, { shouldMockEvents: true });

HTMLElement.prototype.setPointerCapture = () => {};
const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push((ok ? "PASS " : "FAIL ") + label);
const root = createRoot(document.getElementById("root")!);
const wait = async () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
const panel = () => document.querySelector(".recording-panel");
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")]
  .find((node) => node.getAttribute("aria-label") === label || node.textContent === label)!;
const click = async (label: string) => act(async () => button(label).click());
const selectElement = (label: string) => [...document.querySelectorAll<HTMLSelectElement>("select")]
  .find((node) => node.parentElement?.firstChild?.textContent === label)!;
const select = async (label: string, value: string) => {
  const element = selectElement(label);
  await act(async () => { element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); });
};
const checkboxElement = (label: string) => [...document.querySelectorAll<HTMLLabelElement>(".recording-panel__check")]
  .find((node) => node.textContent === label)?.querySelector<HTMLInputElement>("input")!;
const send = async (id: number, phase: RecordingStatus["phase"], extra = {}) => act(async () => {
  await emit<RecordingStatus>("screenshot-recording-status", { id, phase, elapsedMs: 2000, frames: 60, dropped: 0,
    systemPeak: 100, microphonePeak: 200, ...extra });
});
const fullScreen = async () => act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true })));
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
const normal = await act(async () => armScreenshot({ x: -1920, width: innerWidth, height: innerHeight }));
await wait();
await fullScreen();
await click(t.name);
await wait();
check(!!panel() && document.querySelector(".screenshot-selection") && clips === 0, "the panel opens next to an editable selection before capturing");
check(selectElement(t.sound).value === "silent" && selectElement(t.quality).value === "original",
  "recording starts from silent audio and original quality by default");
await select(t.sound, "both");
await select(t.mic, "mic-1");
await select(t.codec, "h265");
await select(t.fps, "60");
await select(t.quality, "standard");
await select(t.limit, "30");
await act(async () => { checkboxElement(t.cursor).click(); checkboxElement(t.highlight).click(); });
await click(t.start);
await wait();
check(starts[0]?.audio === "both" && starts[0]?.microphoneId === "mic-1" && starts[0]?.codec === "h265"
  && starts[0]?.fps === 60 && starts[0]?.rect[0] === -1920 && starts[0]?.quality === "standard"
  && starts[0]?.maxMinutes === 30 && starts[0]?.cursor === false && starts[0]?.highlight === true,
  "selected audio, mic, encoder, fps, quality, limit, cursor, highlight, and monitor origin reach the native recorder");
await send(normal.id, "recording");
check(!!panel()?.hasAttribute("data-compact") && !document.querySelector(".screenshot-selection") && clips === 1 && resizes > 0
  && clipPayloads[0]?.hideIsland === false,
  "the same panel fits its own small window after the selection is released and keeps the island visible by default");
await click(t.pause);
await send(normal.id, "paused");
await click(t.resume);
await send(normal.id, "recording");
await click(t.stop);
await send(normal.id, "done", { draft: true, reason: "disk" });
check(controls.join(",") === "pause,resume,stop" && panel()?.textContent?.includes(t.lowDisk), "pause, resume and stop preserve controls and report a low-disk save");
await wait();
const previewVideo = panel()?.querySelector("video");
check(!!previewVideo && !!button(t.exportGif) && !!button(t.copyMp4) && !!button(t.copyGif)
  && !!button(t.exportApng) && !!button(t.copyApng) && saves.length === 0,
  "a finished draft previews with copy and save actions without saving anything");
const resizesBeforeFullscreen = resizes;
Object.defineProperty(document, "fullscreenElement", { value: previewVideo, configurable: true });
await act(async () => { document.dispatchEvent(new Event("fullscreenchange")); });
await wait();
check(resizes === resizesBeforeFullscreen, "entering video fullscreen preview does not shrink the window with panel resize");
Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
await act(async () => { document.dispatchEvent(new Event("fullscreenchange")); });
await wait();
check(resizes > resizesBeforeFullscreen, "exiting video fullscreen preview restores the compact panel size");
const shelfCheckbox = () => panel()?.querySelector<HTMLInputElement>(".recording-panel__shelf-option input[type='checkbox']");
check(shelfCheckbox()?.checked === true && shelfCheckbox()?.disabled === false && !panel()?.querySelector(".recording-panel__shelf-hint"),
  "when file shelf is enabled the checkbox is active without the disabled hint");
await click(t.copyMp4);
check(copies.length === 1 && copies[0]?.gif === null && copies[0]?.addToShelf === true && !!panel()?.querySelector("video")
  && panel()?.textContent?.includes(t.copiedWithShelf),
  "copying MP4 stages to clipboard and file shelf while keeping the editor open");
await act(async () => { shelfCheckbox()?.click(); });
await select(t.gifWidth, "640");
await select(t.gifFps, "15");
await click(t.copyGif);
check(copies.length === 2 && (copies[1]?.gif as { width: number; fps: number })?.width === 640
  && (copies[1]?.gif as { width: number; fps: number })?.fps === 15 && copies[1]?.addToShelf === false
  && !!panel()?.querySelector("video") && panel()?.textContent?.includes(t.copied),
  "unchecking file shelf copies GIF with chosen width/fps to clipboard only and keeps the editor open");
await click(t.copyApng);
const apngPayload = copies[copies.length - 1]?.gif as { width?: number; fps?: number; format?: string } | null;
check(copies.length === 3 && apngPayload?.width === 640 && apngPayload?.fps === 15 && apngPayload?.format === "apng"
  && !!panel()?.querySelector("video"), "APNG copy uses the same width/fps limits and asks for the apng format");
await act(async () => { shelfCheckbox()?.click(); });
localStorage.setItem("fly-island-settings", JSON.stringify({ shelfEnabled: false }));
await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings" })); });
check(shelfCheckbox()?.disabled === true && shelfCheckbox()?.checked === false
  && panel()?.querySelector(".recording-panel__shelf-hint")?.textContent === `${t.shelfDisabledPrefix}${t.shelfDisabledAction}${t.shelfDisabledSuffix}`,
  "disabling file shelf disables the checkbox and shows the inline jump hint");
await click(t.shelfDisabledAction);
check(openedSettings === 1 && localStorage.getItem("fly-island-settings-focus")?.includes('"section":"shelf"'),
  "clicking the inline link jumps to the file shelf settings");
await click(t.copyMp4);
check(copies.length === 4 && copies[3]?.addToShelf === false && panel()?.textContent?.includes(t.copied),
  "copying while file shelf is off still copies to clipboard without forcing shelf on");
localStorage.setItem("fly-island-settings", JSON.stringify({ shelfEnabled: true }));
await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings" })); });
check(shelfCheckbox()?.disabled === false && shelfCheckbox()?.checked === true && !panel()?.querySelector(".recording-panel__shelf-hint"),
  "re-enabling file shelf restores the checkbox and hides the disabled hint");
await click(t.saveAs);
check(saves.length === 0 && !!panel()?.querySelector("video"), "cancelling Save As leaves the preview available");
selectedPath = "C:/Videos/recording.mp4";
await click(t.saveAs);
check(saves.length === 1 && !!panel()?.querySelector("video") && panel()?.textContent?.includes("Disk error"),
  "a failed save retains the draft and offers retry");
saveFails = false;
await click(t.saveAs);
check(saves[1]?.target === selectedPath && saves[1]?.fromMs === 0 && saves[1]?.toMs === 2000
  && !panel()?.querySelector("video") && !!button(t.reveal), "a successful Save As commits the full recording");
await click(t.close);
check(!panel(), "closing the saved result dismisses the capture session");
const direct = await act(async () => armScreenshot({ recording: true, width: innerWidth, height: innerHeight }));
await wait();
check(document.querySelector(".screenshot-hint")?.textContent === t.selectRegion, "direct shortcut leads to region selection");
await fullScreen();
await wait();
check(!!panel() && !document.querySelector(".screenshot-toolbar") && direct.id !== normal.id,
  "direct recording opens the control panel for the next independent capture session");
check(selectElement(t.sound).value === "both" && selectElement(t.mic).value === "mic-1"
  && selectElement(t.codec).value === "h265" && selectElement(t.fps).value === "60"
  && selectElement(t.quality).value === "standard" && selectElement(t.limit).value === "30"
  && checkboxElement(t.cursor).checked === false && checkboxElement(t.highlight).checked === true
  && checkboxElement(t.hideIsland).checked === false,
  "reopening recording remembers all choices from the previous session");
await select(t.delay, "3");
check(JSON.parse(localStorage.getItem("fly-island-screenshot-settings") || "{}").recordingPreferences?.delay === 3,
  "changing countdown delay saves it to recording preferences");
await select(t.delay, "0");
await act(async () => { checkboxElement(t.hideIsland).click(); });
await click(t.start);
await send(direct.id, "done", { draft: true });
await wait();
check(clipPayloads[clipPayloads.length - 1]?.hideIsland === true
  && selectElement(t.gifWidth).value === "640" && selectElement(t.gifFps).value === "15",
  "checking hide island forwards hideIsland=true and editor remembers previous GIF width and fps");
await click(t.discard);
check(!panel() && saves.length === 2, "discard closes the unsaved recording without exporting");
document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
