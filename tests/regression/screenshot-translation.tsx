import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { armScreenshot, takeFrame } from "./screenshotArm";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
const query = new URLSearchParams(location.search);
const lang = query.get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem("fly-island-locale", lang);
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: query.get("theme") ?? "dark" }));
localStorage.setItem(
  "fly-island-translation-settings",
  JSON.stringify({ provider: "custom", direction: "en-zh", customBaseUrl: "http://localhost:1234/v1", models: { custom: "local-model" } }),
);
const t = TRANSLATIONS[lang].screenshot;
mockWindows("screenshot");

let ocrCalls = 0;
let pinWindowCalls = 0;
let dismissed = 0;
let exportedPng = "";
let ocrResponse: [string, number, number, number, number][] = [
  ["Hello", 20, 24, 60, 22],
  ["world", 84, 24, 60, 22],
  ["Status", 20, 62, 100, 22],
];
const pendingResolvers: Array<() => void> = [];
let holdTranslations = false;
const translateCalls: Record<string, unknown>[] = [];

mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  switch (command) {
    case "screenshot_frame": return takeFrame(payload);
    case "screenshot_fonts": return ["Segoe UI"];
    case "screenshot_pin_image": pinWindowCalls++; return "pinned-image-unexpected";
    case "screenshot_dismiss": dismissed++; return null;
    case "screenshot_ocr_lines": ocrCalls++; return ocrResponse;
    case "screenshot_copy_png": exportedPng = String(args.pngBase64); return Promise.reject("keep open");
    case "translate_text":
    case "translate_text_batch": {
      translateCalls.push(args);
      const translate = (text: unknown) => text === "Hello world" ? "你好世界" : "状态正常";
      const result = Array.isArray(args.texts) ? args.texts.map(translate) : translate(args.text);
      if (holdTranslations) {
        return new Promise<string | string[]>((resolve) => { pendingResolvers.push(() => resolve(result)); });
      }
      return result;
    }
    default: return null;
  }
}, { shouldMockEvents: true });

HTMLElement.prototype.setPointerCapture = () => {};
const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push(`${ok ? "PASS" : "FAIL"} ${label}`);
const settle = async (ms = 40) => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
};

const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));

const paintFrame = (rgba: Uint8Array, width: number, height: number) => {
  // Light gray paper (240, 240, 240) with dark strokes inside the selection text area
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 240; rgba[i * 4 + 1] = 240; rgba[i * 4 + 2] = 240; rgba[i * 4 + 3] = 255;
  }
  for (let y = 50; y < Math.min(height, 140); y += 2) {
    for (let x = 40; x < Math.min(width, 220); x += 2) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 20; rgba[idx + 1] = 20; rgba[idx + 2] = 20;
    }
  }
};

await act(async () => {
  await armScreenshot({ width: innerWidth, height: innerHeight, scale: 1, paint: paintFrame });
  await new Promise((resolve) => setTimeout(resolve, 40));
});

const overlay = document.querySelector<HTMLElement>(".screenshot-overlay")!;
const selW = Math.min(300, Math.max(180, innerWidth - 60));
const selH = Math.min(160, Math.max(110, innerHeight - 80));
const dragSelect = async (x0: number, y0: number, x1: number, y1: number) => {
  await act(async () => overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: x0, clientY: y0, pointerId: 1 })));
  await act(async () => overlay.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x1, clientY: y1, pointerId: 1 })));
  await act(async () => overlay.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x1, clientY: y1, pointerId: 1 })));
};
await dragSelect(20, 20, 20 + selW, 20 + selH);

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label)!;
const canvasHasPixels = (canvas: HTMLCanvasElement | null) => {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return false;
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
  return false;
};

// 1. Start inline translation while holding response to verify green active + spinner
holdTranslations = true;
await act(async () => { button(t.translate).click(); });
await settle(20);
const translateBtn = button(t.translate);
check(translateBtn.classList.contains("screenshot-tool-active") && !!translateBtn.querySelector(".screenshot-tool-spinner"),
  "clicking translate activates green state and shows loading spinner");
check(pinWindowCalls === 0 && dismissed === 0, "inline translation stays inside overlay without opening any window");
check(!canvasHasPixels(document.querySelector<HTMLCanvasElement>(".screenshot-translation-canvas")), "pending batch does not paint partial results");

// Resolve held translation requests
holdTranslations = false;
await act(async () => {
  pendingResolvers.splice(0).forEach((resolve) => resolve());
});
await settle();

const translationCanvas = document.querySelector<HTMLCanvasElement>(".screenshot-translation-canvas")!;
check(ocrCalls === 1 && translateCalls.length === 1 && JSON.stringify(translateCalls[0]?.texts) === JSON.stringify(["Hello world", "Status"]),
  "runs OCR once and translates all natural lines in one batch");
check(translateCalls[0]?.provider === "custom" && translateCalls[0]?.baseUrl === "http://localhost:1234/v1" && translateCalls[0]?.model === "local-model" && translateCalls[0]?.direction === "en-zh",
  "reuses Fly Island translation service, model and direction");
check(translateBtn.classList.contains("screenshot-tool-active") && !translateBtn.querySelector(".screenshot-tool-spinner"),
  "finished translation stays active without spinner");
check(canvasHasPixels(translationCanvas), "translated overlay canvas paints translated lines in place");

// 2. Export while translated includes translation layer
await act(async () => { button(t.complete).click(); });
const translatedExport = exportedPng;

// 3. Clicking translate again switches back to original without re-requesting
await act(async () => { button(t.translate).click(); });
await settle(20);
check(!button(t.translate).classList.contains("screenshot-tool-active") && !canvasHasPixels(translationCanvas),
  "clicking translate again restores original image");
await act(async () => { button(t.complete).click(); });
const originalExport = exportedPng;
check(translatedExport.length > 0 && originalExport.length > 0 && translatedExport !== originalExport,
  "export in translated mode composites the translated layer");

// 4. Clicking translate a third time uses cached translation without new requests
await act(async () => { button(t.translate).click(); });
await settle(20);
check(ocrCalls === 1 && translateCalls.length === 1 && canvasHasPixels(translationCanvas),
  "re-enabling translation uses cached result without new OCR or translation calls");

// 5. Resizing selection discards cached translation and exits translated mode
const seHandle = document.querySelector<HTMLElement>(".screenshot-handle-se")!;
await act(async () => seHandle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 20 + selW, clientY: 20 + selH, pointerId: 1 })));
await act(async () => overlay.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 20 + selW - 20, clientY: 20 + selH - 10, pointerId: 1 })));
await act(async () => overlay.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 20 + selW - 20, clientY: 20 + selH - 10, pointerId: 1 })));
await settle(20);
check(!button(t.translate).classList.contains("screenshot-tool-active") && !canvasHasPixels(document.querySelector<HTMLCanvasElement>(".screenshot-translation-canvas")),
  "resizing selection discards translation and exits translated mode");

// 6. Chinese text with Chinese target setting flips direction to auto/en
ocrResponse = [["微 信 电 脑 端", 20, 24, 140, 22]];
await act(async () => { button(t.translate).click(); });
await settle();
check(translateCalls[1]?.text === "微信电脑端" && translateCalls[1]?.direction === "auto/en",
  "Chinese source with Chinese target flips direction to English and cleans CJK spaces");

// 7. Empty OCR shows dark toast and exits translation mode
await act(async () => { button(t.translate).click(); });
ocrResponse = [];
await act(async () => seHandle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 20 + selW - 20, clientY: 20 + selH - 10, pointerId: 1 })));
await act(async () => overlay.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 20 + selW - 10, clientY: 20 + selH - 10, pointerId: 1 })));
await act(async () => overlay.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 20 + selW - 10, clientY: 20 + selH - 10, pointerId: 1 })));
await act(async () => { button(t.translate).click(); });
await settle();
const failureToast = document.querySelector<HTMLElement>(".screenshot-failure");
check(!!failureToast && failureToast.textContent === t.nothingFound && !button(t.translate).classList.contains("screenshot-tool-active"),
  "empty OCR displays dark toast and exits translation mode");

// 8. Closing screenshot cancels in-flight translation and ignores late responses
ocrResponse = Array.from({ length: 6 }, (_, index) => [`Row ${index} ${"a".repeat(1260)}`, 20, 10 + index * 21, 140, 16]);
holdTranslations = true;
const beforeCancelCalls = translateCalls.length;
await act(async () => { button(t.translate).click(); });
await settle(20);
await act(async () => { button(t.cancel).click(); });
await settle(20);
const dispatchedBeforeClose = translateCalls.length - beforeCancelCalls;
await act(async () => { pendingResolvers.splice(0).forEach((resolve) => resolve()); });
await settle(20);
check(dismissed === 1 && dispatchedBeforeClose === 4 && translateCalls.length - beforeCancelCalls === 4 &&
  !canvasHasPixels(document.querySelector<HTMLCanvasElement>(".screenshot-translation-canvas")),
  "closing screenshot stops queued translation requests and drops late results");

document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((message) => message.startsWith("FAIL")) ? "failed" : "passed";
if (query.has("preview")) document.getElementById("results")!.style.display = "none";
