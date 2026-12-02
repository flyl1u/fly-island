import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { ScreenshotSelectedTranslation } from "../../src/windows/screenshot/ScreenshotSelectedTranslation";
import { DEFAULT_CAPTURE_ACTIONS } from "../../src/features/screenshot/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem("fly-island-locale", "zh-CN");
localStorage.setItem("fly-island-screenshot-settings", JSON.stringify({ actions: { ...DEFAULT_CAPTURE_ACTIONS, undo: "Alt+Z" } }));
mockWindows("screenshot");
const t = TRANSLATIONS["zh-CN"].screenshot;
const width = innerWidth * 2, height = innerHeight * 2;
let activated = 0, requests = 0, windowsReady: (() => void) | null = null;
let translated: Record<string, unknown> | null = null;
let activationFailure = false, rawFailure = false;
const startupErrors: Record<string, unknown>[] = [];
mockIPC((command, payload) => {
  if (command === "screenshot_window_rect") return [-width, 0, width, height];
  if (command === "screenshot_raw") {
    requests++;
    if (rawFailure) return Promise.reject("desktop copy unavailable");
    const data = new ArrayBuffer(8 + width * height * 4);
    new DataView(data).setUint32(0, width, true); new DataView(data).setUint32(4, height, true);
    const pixels = new Uint8Array(data, 8);
    for (let i = 0; i < pixels.length; i += 4) { pixels[i] = 240; pixels[i + 1] = 120; pixels[i + 2] = 40; pixels[i + 3] = 255; }
    return data;
  }
  if (command === "screenshot_windows") return new Promise((resolve) => {
    windowsReady = () => resolve([[-width + 100, 100, -width + 700, 500]]);
  });
  if (command === "plugin:window|cursor_position") return { x: -width + 300, y: 200 };
  if (command === "screenshot_activate") { activated++; return activationFailure ? Promise.reject("foreground refused") : null; }
  if (command === "screenshot_failed") { startupErrors.push(payload as Record<string, unknown>); return null; }
  if (command === "screenshot_fonts") return ["Segoe UI"];
  if (command === "translate_text") { translated = payload as Record<string, unknown>; return "Hello island"; }
  return null;
}, { shouldMockEvents: true });
HTMLElement.prototype.setPointerCapture = () => {};
const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push(`${ok ? "PASS" : "FAIL"} ${label}`);
const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
await act(async () => { await emit("screenshot-arm"); await new Promise((resolve) => setTimeout(resolve, 60)); });
check(activated > 0 && requests === 1 && !document.querySelector(".screenshot-failure"), "stale hidden viewport cannot delay activation or trigger the former DPI timeout");
await act(async () => { (windowsReady as (() => void) | null)?.(); });
const candidate = document.querySelector<HTMLElement>(".screenshot-hover")!;
const box = candidate?.getBoundingClientRect();
const style = candidate && getComputedStyle(candidate);
check(box?.x === 50 && box?.y === 50 && box?.width === 300 && box?.height === 200,
  "cursor preselects the correct physical window before the first click");
check(style?.backgroundColor === "rgba(0, 0, 0, 0)" && style.boxShadow.includes("9999px") && !document.querySelector(".screenshot-dim")
  && getComputedStyle(document.querySelector(".screenshot-overlay")!).backgroundColor === "rgba(0, 0, 0, 0)",
  "preselected window stays bright and only its outside receives a shadow");
const backdrop = document.querySelector<HTMLCanvasElement>(".screenshot-backdrop")!;
check(String(backdrop.getContext("2d")!.getImageData(150, 150, 1, 1).data) === "240,120,40,255", "preselection never darkens the source pixels");
const overlay = document.querySelector<HTMLElement>(".screenshot-overlay")!;
const pointer = async (target: Element, type: string, x: number, y: number) => {
  await act(async () => target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y })));
};
await pointer(overlay, "pointerdown", 150, 100); await pointer(overlay, "pointerup", 150, 100);
const selection = document.querySelector<HTMLElement>(".screenshot-selection")!;
check(selection.getBoundingClientRect().width === 300 && getComputedStyle(selection).boxShadow.includes("9999px"), "confirming keeps the same clear window and shaded outside");
const canvas = document.querySelector<HTMLCanvasElement>(".screenshot-canvas")!;
check(canvas.width === 1 && canvas.height === 1, "empty selection avoids a full-resolution annotation allocation");
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label)!;
await act(async () => button(t.toolShape).click());
await pointer(canvas, "pointerdown", 100, 100); await pointer(canvas, "pointermove", 200, 150); await pointer(canvas, "pointerup", 200, 150);
check(canvas.width === 600 && canvas.height === 400, "drawing allocates the exact physical annotation size on demand");
check(button(t.undo).title.includes("Alt+Z"), "tooltip shows the configured action shortcut");
await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", altKey: true })));
check(canvas.width === 1 && canvas.height === 1, "configured Alt+Z undoes an existing mark");
await act(async () => { await emit("screenshot-arm"); await new Promise((resolve) => setTimeout(resolve, 40)); });
await pointer(overlay, "pointermove", 700, 500);
await act(async () => { (windowsReady as (() => void) | null)?.(); });
check(requests === 2 && !document.querySelector(".screenshot-selection"), "repeat session takes one fresh frame and clears the old selection");
check(document.querySelector<HTMLElement>(".screenshot-hover")?.getBoundingClientRect().width === innerWidth,
  "slow window enumeration uses the latest pointer instead of jumping back to its initial position");
const activationsBeforeFailure = activated;
activationFailure = true;
await act(async () => { await emit("screenshot-arm"); await new Promise((resolve) => setTimeout(resolve, 40)); });
check(activated === activationsBeforeFailure + 1 && startupErrors.length === 1 && startupErrors[0].message === "foreground refused",
  "activation refusal cancels with a small error message instead of reopening a blank inactive fullscreen window");
activationFailure = false; rawFailure = true;
await act(async () => { await emit("screenshot-arm"); await new Promise((resolve) => setTimeout(resolve, 40)); });
check(startupErrors.length === 2 && activated === activationsBeforeFailure + 1,
  "desktop copy failure never exposes a blank capture window");
rawFailure = false;
await act(async () => { await emit("screenshot-arm"); await new Promise((resolve) => setTimeout(resolve, 40)); });
check(!document.querySelector(".screenshot-failure") && activated > activationsBeforeFailure + 1,
  "the next shortcut can start a fresh capture after startup failures");
await act(async () => root.render(<I18nProvider><ScreenshotSelectedTranslation><textarea defaultValue="Hello island, welcome" /></ScreenshotSelectedTranslation></I18nProvider>));
const input = document.querySelector("textarea")!;
await act(async () => { input.focus(); input.setSelectionRange(0, 12); document.dispatchEvent(new Event("selectionchange")); });
check(!translated, "selecting text does not automatically send a network request");
await act(async () => document.querySelector<HTMLButtonElement>(".screenshot-selected-translation button")!.click());
check(translated?.["text"] === "Hello island" && translated?.["provider"] === "google" && translated?.["model"] === null,
  "explicit selection translation reuses the host Google service without an AI model");
check(document.querySelector('[role="status"]')?.textContent === "Hello island", "selection result flows in the pane without an image overlay");
document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
