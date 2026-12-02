import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { SCREENSHOT_SETTINGS_KEY } from "../../src/features/screenshot/storage";
import { I18nProvider } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { armScreenshot, takeFrame } from "./screenshotArm";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const dpr = window.devicePixelRatio;
const width = Math.round(innerWidth * dpr);
const height = Math.round(innerHeight * dpr);
const x = -width;
const y = -80;
const margin = 2;
const first = [x + margin, y + 42, x + 242, y + 202] as [number, number, number, number];
const second = [x + 300, y + 64, x + 560, y + 254] as [number, number, number, number];
const sx = width / innerWidth;
const sy = height / innerHeight;
const mask = () => document.querySelector<SVGPathElement>(".screenshot-mask path")!;
const dims = (x: number, y: number) => mask().isPointInFill(new DOMPoint(x / sx, y / sy));
const hover = () => document.querySelector<HTMLElement>(".screenshot-hover");
const dismissed: number[] = [];
let readyOnFirstShow = false;
mockWindows("screenshot");
localStorage.removeItem(SCREENSHOT_SETTINGS_KEY);
mockIPC((command, payload) => {
  if (command === "screenshot_frame") return takeFrame(payload);
  if (command === "screenshot_fonts") return [];
  if (command === "screenshot_activate") {
    readyOnFirstShow ||= !!hover() && !!mask() && !dims(30, 60) && dims(1, 60);
  }
  if (command === "screenshot_dismiss") dismissed.push((payload as { id: number }).id);
  return null;
}, { shouldMockEvents: true });
HTMLElement.prototype.setPointerCapture = () => {};

const results: string[] = [];
const check = (condition: unknown, label: string) => results.push(`${condition ? "PASS" : "FAIL"} ${label}`);
const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
const spec = { x, y, width, height, cursor: [x + 30, y + 60] as [number, number], windows: [first, second] };
const initial = await armInAct();
const overlay = document.querySelector(".screenshot-overlay")!;
const cursor = (type: string, x: number, y: number) => act(async () => {
  overlay.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x / sx, clientY: y / sy }));
});
check(readyOnFirstShow, "first frame has the final mask and an exact cutout at a near-edge physical boundary");
check(hover()?.textContent?.includes("240 x 160") && !hover()?.querySelector(".screenshot-handle"), "candidate reports physical dimensions without handles");
const shade = mask();
await cursor("pointermove", 420, 120);
check(mask() === shade && dims(30, 60) && !dims(420, 120) && dims(299, 120), "moving changes the cutout to the next source window");
const path = mask().getAttribute("d");
const fill = getComputedStyle(mask()).fill;
await cursor("pointerdown", 420, 120);
check(mask().getAttribute("d") === path, "pointer down preserves the candidate cutout");
await cursor("pointerup", 420, 120);
check(mask() === shade && mask().getAttribute("d") === path && getComputedStyle(mask()).fill === fill
  && document.querySelectorAll(".screenshot-selection .screenshot-handle").length === 8,
"confirmation preserves the same mask and adds selection handles");
await act(async () => { await emit("screenshot-escape", initial); });
const desktopId = await armInAct([]);
const desktop = hover()!;
const full = desktop.getBoundingClientRect();
const line = getComputedStyle(desktop, "::before");
check(full.left === 0 && full.top === 0 && full.right === innerWidth && full.bottom === innerHeight
  && Math.abs(parseFloat(line.getPropertyValue("--screenshot-line-x")) * sx - Math.max(2, Math.round(sx * 1.5))) < 0.001
  && Math.abs(parseFloat(line.getPropertyValue("--screenshot-line-y")) * sy - Math.max(2, Math.round(sy * 1.5))) < 0.001
  && line.backgroundImage.includes("rgb(7, 193, 96)") && line.boxShadow === "none" && parseFloat(line.insetBlockStart) >= 0,
"desktop frame is drawn inside all four edges with DPI-rounded physical line widths");
check(!dims(0.5, 0.5) && !dims(width - 0.5, height - 0.5), "full desktop keeps the whole source at original brightness");
await act(async () => { await emit("screenshot-escape", initial); });
check(hover() === desktop && dismissed.length === 1, "a stale native Escape cannot close a newly armed session");
await act(async () => {
  overlay.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
});
check(dismissed[1] === desktopId && !document.querySelector(".screenshot-mask"), "right-click dismisses the correct session and removes the mask");
document.getElementById("results")!.textContent = results.join("\n");
document.documentElement.dataset.testResult = results.some((message) => message.startsWith("FAIL")) ? "failed" : "passed";

async function armInAct(windows = spec.windows) {
  let id = 0;
  await act(async () => { id = (await armScreenshot({ ...spec, windows })).id; });
  return id;
}
