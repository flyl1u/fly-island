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

// Window highlighting, physical pixel probe, selection resizing, and exit controls.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
localStorage.setItem("fly-island-locale", "zh-CN");
// Pages on one worker share a browser profile; screenshot-plugin turns the magnifier off there.
localStorage.removeItem(SCREENSHOT_SETTINGS_KEY);
mockWindows("screenshot");
let dismissed = 0, activated = 0, copiedText = "", copiedImage = 0;
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "screenshot_frame") return takeFrame(payload);
  if (command === "screenshot_activate") { activated++; return null; }
  if (command === "screenshot_dismiss") { dismissed++; return null; }
  if (command === "screenshot_copy_text") { copiedText = String(args.text); return null; }
  if (command === "screenshot_copy_png") { copiedImage++; return Promise.reject("keep open"); }
  if (command === "screenshot_fonts") return ["Segoe UI"];
  return null;
}, { shouldMockEvents: true });
HTMLElement.prototype.setPointerCapture = () => {};
const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push(`${ok ? "PASS" : "FAIL"} ${label}`);
const frame = () => new Promise((resolve) => setTimeout(resolve, 40));
const pointer = async (target: Element, type: string, x: number, y: number, button = 0) => {
  await act(async () => { target.dispatchEvent(new PointerEvent(type, { bubbles: true, button, clientX: x, clientY: y, pointerId: 1 })); await frame(); });
};
const drag = async (target: Element, x: number, y: number, toX: number, toY: number) => {
  await pointer(target, "pointerdown", x, y); await pointer(target, "pointermove", toX, toY); await pointer(target, "pointerup", toX, toY);
};
const key = async (value: string, init: KeyboardEventInit = {}) => {
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, ...init })); await frame(); });
};
const selection = () => document.querySelector<HTMLElement>(".screenshot-selection");
const geometry = () => { const node = selection()!; return [node.style.left, node.style.top, node.style.width, node.style.height].join(" "); };
const arm = async (cursor: [number, number]) => {
  await act(async () => {
    await armScreenshot({ width: innerWidth, height: innerHeight, cursor, windows: [[100, 80, 500, 380]] });
    await frame();
  });
};

const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
await arm([150, 120]);
const overlay = document.querySelector<HTMLElement>(".screenshot-overlay")!;
const hover = document.querySelector<HTMLElement>(".screenshot-hover");
check(activated === 1 && hover?.style.left === "100px" && !selection(), "window under the frozen cursor is highlighted immediately");
check(getComputedStyle(hover!).backgroundImage.includes("rgb(26, 173, 25)"), "candidate window uses the screenshot theme green");
const magnifier = document.querySelector<HTMLElement>(".screenshot-magnifier")!;
check(!magnifier.hidden && magnifier.textContent?.includes("(150, 120)") && magnifier.textContent.includes("#DCDCDC"),
  "magnifier shows physical coordinates and color before the mouse moves");
await pointer(overlay, "pointermove", 640, 420);
check(magnifier.textContent?.includes("(640, 420)"), "magnifier follows the pointer");
await key("Shift", { shiftKey: true });
check(magnifier.textContent?.includes("RGB(220, 220, 220)"), "Shift switches the color format");
await key("c", { ctrlKey: true });
check(copiedText === "rgb(220, 220, 220)" && dismissed === 1, "Ctrl+C copies the color under the cursor and ends the screenshot");
await key("Shift", { shiftKey: true });

await arm([600, 500]);
await drag(overlay, 200, 200, 400, 300);
check(geometry() === "200px 200px 200px 100px" && magnifier.hidden, "dragging creates a selection and hides the magnifier");
check(getComputedStyle(selection()!).outlineWidth === "2px", "selection border is 2px");
await drag(document.querySelector(".screenshot-edge-e")!, 400, 250, 460, 280);
check(geometry() === "200px 200px 260px 100px", "right edge changes only the width");
await drag(document.querySelector(".screenshot-edge-s")!, 300, 300, 330, 360);
check(geometry() === "200px 200px 260px 160px", "bottom edge changes only the height");
await drag(document.querySelector(".screenshot-handle-se")!, 460, 360, 120, 140);
check(geometry() === "120px 140px 80px 60px", "dragging a corner past the opposite corner flips the selection");
await drag(document.querySelector(".screenshot-edge-n")!, 160, 140, 160, 260);
check(geometry() === "120px 200px 80px 60px", "dragging the top edge below the bottom edge flips vertically");
const canvas = document.querySelector<HTMLCanvasElement>(".screenshot-canvas")!;
await drag(canvas, 150, 220, -500, -500);
check(geometry() === "0px 0px 80px 60px", "moving the selection stops at the screen edge");
await key("c", { ctrlKey: true });
check(copiedImage === 1 && copiedText === "rgb(220, 220, 220)", "Ctrl+C with a selection copies the screenshot, not a color");
await act(async () => { overlay.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); await frame(); });
check(!selection() && dismissed === 1, "right-click cancels the selection and returns to choosing");
await act(async () => { await emit("screenshot-escape"); await frame(); });
check(dismissed === 2, "native Escape ends the screenshot even without keyboard focus");

await arm([20, 20]);
const desktop = document.querySelector<HTMLElement>(".screenshot-hover")!;
check(desktop.getBoundingClientRect().width === innerWidth && desktop.getBoundingClientRect().height === innerHeight
  && getComputedStyle(desktop).backgroundSize === "100% 2px, 100% 2px, 2px 100%, 2px 100%",
"full-desktop candidate shows a 2px inset frame on all four viewport edges");
await key("a", { ctrlKey: true });
check(selection()?.classList.contains("screenshot-selection-fullscreen") && geometry() === `0px 0px ${innerWidth}px ${innerHeight}px`, "Ctrl+A selects the whole screen");
await drag(document.querySelector(".screenshot-edge-w")!, 0, 300, 200, 300);
check(geometry() === `200px 0px ${innerWidth - 200}px ${innerHeight}px`, "a full-screen selection can be narrowed from its edge");

document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
