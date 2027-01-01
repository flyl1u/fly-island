import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { SCREENSHOT_SETTINGS_KEY } from "../../src/features/screenshot/storage";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { armScreenshot, takeFrame } from "./screenshotArm";

// Window highlighting, physical pixel probe, selection resizing, and exit controls.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
localStorage.setItem("fly-island-locale", "zh-CN");
// Pages on one worker share a browser profile; screenshot-plugin turns the magnifier off there.
localStorage.removeItem(SCREENSHOT_SETTINGS_KEY);
mockWindows("screenshot");
const t = TRANSLATIONS["zh-CN"].screenshot;
const monitorOrigin = { x: -innerWidth, y: -100 };
let keepCopyOpen = true;
let dismissed = 0, activated = 0, copiedText = "", copiedImage = 0;
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "screenshot_frame") return takeFrame(payload);
  if (command === "screenshot_activate") { activated++; return null; }
  if (command === "screenshot_dismiss") { dismissed++; return null; }
  if (command === "screenshot_copy_text") { copiedText = String(args.text); return null; }
  if (command === "screenshot_copy_png") { copiedImage++; return keepCopyOpen ? Promise.reject("keep open") : null; }
  if (command === "screenshot_fonts") return ["Segoe UI"];
  if (command === "plugin:window|current_monitor") return { name: "Secondary", scaleFactor: 1,
    position: monitorOrigin, size: { width: innerWidth, height: innerHeight },
    workArea: { position: monitorOrigin, size: { width: innerWidth, height: innerHeight - 40 } } };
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
const bar = () => document.querySelector<HTMLElement>(".screenshot-toolbar")!;
const button = (label: string) => bar().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const click = (label: string) => act(async () => button(label).click());
const visible = ({ left, right, top, bottom }: DOMRect) => left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
const geometry = () => { const node = selection()!; return [node.style.left, node.style.top, node.style.width, node.style.height].join(" "); };
const arm = async (cursor: [number, number]) => {
  await act(async () => {
    const { x, y } = monitorOrigin;
    await armScreenshot({ x, y, width: innerWidth, height: innerHeight, cursor: [x + cursor[0], y + cursor[1]],
      windows: [[x + 100, y + 80, x + 750, y + 380]] });
    await frame();
  });
};

const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
await arm([150, 120]);
const overlay = document.querySelector<HTMLElement>(".screenshot-overlay")!;
const hover = document.querySelector<HTMLElement>(".screenshot-hover");
check(activated === 1 && hover?.style.left === "100px" && !selection(), "window under the frozen cursor is highlighted immediately");
const hoverBorder = getComputedStyle(hover!, "::before").backgroundImage;
check(hoverBorder.includes("rgb(7, 193, 96)"), "candidate window uses the screenshot theme green");
const magnifier = document.querySelector<HTMLElement>(".screenshot-magnifier")!;
check(!magnifier.hidden && magnifier.textContent?.includes(`${t.magnifierPosition}150, 120`) && magnifier.textContent.includes(`${t.magnifierColor}#DCDCDC`),
  "magnifier shows physical coordinates and color before the mouse moves");
const zoom = magnifier.querySelector(".screenshot-magnifier-zoom")!;
check(magnifier.offsetWidth === 128 && zoom.getBoundingClientRect().height === 96
  && getComputedStyle(zoom, "::before").backgroundColor === "rgb(7, 193, 96)" && getComputedStyle(zoom, "::after").height === "1px"
  && magnifier.textContent?.includes(t.magnifierHint), "magnifier has the 128 by 96 zoom, green crosshair and localized copy hint");
await pointer(overlay, "pointermove", 640, 420);
check(magnifier.textContent?.includes("640, 420"), "magnifier follows the pointer");
await key("Shift", { shiftKey: true });
check(magnifier.textContent?.includes("RGB(220, 220, 220)"), "Shift switches the color format");
await key("c", { ctrlKey: true });
check(copiedText === "rgb(220, 220, 220)" && dismissed === 1, "Ctrl+C copies the color under the cursor and ends the screenshot");
await key("Shift", { shiftKey: true });

await arm([600, 500]);
await drag(overlay, 200, 200, 400, 300);
check(geometry() === "200px 200px 200px 100px" && magnifier.hidden, "dragging creates a selection and hides the magnifier");
const handle = document.querySelector(".screenshot-handle")!;
check(getComputedStyle(selection()!, "::before").backgroundImage === hoverBorder
  && getComputedStyle(selection()!, "::before").backgroundSize === "100% 2px, 100% 2px, 2px 100%, 2px 100%",
"confirmed selection has the same two-physical-pixel frame as hover");
check(handle.getBoundingClientRect().width === 16 && getComputedStyle(handle, "::before").width === "6px"
  && getComputedStyle(handle, "::before").borderRadius === "1px" && getComputedStyle(handle, "::before").borderWidth === "0px",
"selection handle is a 6px square with no border inside a 16px hit box");
check(bar().getBoundingClientRect().top === 306 && bar().getBoundingClientRect().left === 0 && visible(bar().getBoundingClientRect()),
  "narrow drag places the toolbar 6px below and clamps it to the left screen edge");
const toolButtons = [...bar().querySelectorAll<HTMLButtonElement>("button")];
const toolLabels = [t.shapeRect, t.shapeEllipse, t.toolArrow, t.toolLine, t.toolPolyline, t.toolPen, t.toolNumber, t.toolBlur, t.toolText,
  t.translate, t.extractText, t.scroll.arm, t.plugin.recording, t.undo, t.save, t.pinToDesktop, t.cancel, t.complete];
check(toolButtons.map((item) => item.getAttribute("aria-label")).join("|") === toolLabels.join("|")
  && bar().querySelectorAll(".screenshot-tool-separator").length === 3, "single row has the specified tool order and three separators");
check(getComputedStyle(bar()).height === "44px" && toolButtons.every((item) => item.offsetWidth === 30 && item.offsetHeight === 30
  && item.querySelector("svg")?.getAttribute("viewBox") === "0 0 24 24"), "toolbar has 44px height and 30px tools with custom 24-unit icons");
check(button(t.undo).disabled && getComputedStyle(button(t.undo)).color === "rgb(201, 185, 166)", "undo is grey and disabled with no history");
await click(t.shapeRect);
const properties = document.querySelector<HTMLElement>(".screenshot-properties")!;
const panel = properties.getBoundingClientRect(), rectButton = button(t.shapeRect).getBoundingClientRect();
check(panel.top === bar().getBoundingClientRect().bottom + 6 && visible(panel)
  && panel.x + parseFloat(getComputedStyle(properties, "::before").left) === rectButton.x + rectButton.width / 2,
"properties appear below the toolbar with their triangle pointing to the active tool");

// Drag toolbar via grip handle: selection stays put, properties follow, and position persists across drawing.
const grip = bar().querySelector<HTMLElement>(".screenshot-toolbar-grip")!;
const selectionBeforeDrag = geometry();
const barBeforeDrag = bar().getBoundingClientRect();
await drag(grip, barBeforeDrag.left + 10, barBeforeDrag.top + 20, barBeforeDrag.left + 130, barBeforeDrag.top + 80);
const barAfterGripDrag = bar().getBoundingClientRect();
const panelAfterGripDrag = document.querySelector<HTMLElement>(".screenshot-properties")!.getBoundingClientRect();
check(
  Math.abs(barAfterGripDrag.left - (barBeforeDrag.left + 120)) <= 1
    && Math.abs(barAfterGripDrag.top - (barBeforeDrag.top + 60)) <= 1
    && geometry() === selectionBeforeDrag
    && panelAfterGripDrag.top === barAfterGripDrag.bottom + 6
    && visible(panelAfterGripDrag),
  "dragging the grip handle moves the toolbar and its properties panel without moving the selection",
);
// Dragging toolbar via empty non-button space (separator) near bottom edge clamps inside viewport and flips properties upward.
const separator = bar().querySelector<HTMLElement>(".screenshot-tool-separator")!;
const sepBox = separator.getBoundingClientRect();
await drag(separator, sepBox.left, sepBox.top + 8, sepBox.left + 2000, sepBox.top + 2000);
const clampedBar = bar().getBoundingClientRect();
const flippedPanel = document.querySelector<HTMLElement>(".screenshot-properties")!.getBoundingClientRect();
check(
  visible(clampedBar)
    && clampedBar.right === innerWidth && clampedBar.bottom === innerHeight
    && flippedPanel.bottom === clampedBar.top - 6 && visible(flippedPanel)
    && geometry() === selectionBeforeDrag,
  "dragging empty toolbar space clamps inside the screen and flips properties above when near the bottom edge",
);
await drag(document.querySelector(".screenshot-canvas")!, 220, 220, 330, 270);
check(!button(t.undo).disabled, "drawing enables undo");
const barAfterDraw = bar().getBoundingClientRect();
check(
  barAfterDraw.left === clampedBar.left && barAfterDraw.top === clampedBar.top,
  "dragged toolbar position persists within the screenshot session after drawing an annotation",
);
await click(t.undo);
check(button(t.undo).disabled, "undo disables again after exhausting the history");
await click(t.shapeRect);
check(button(t.shapeRect).getAttribute("aria-pressed") === "false" && !document.querySelector(".screenshot-properties"),
  "clicking the active tool returns to move and hides its properties");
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
  && getComputedStyle(desktop, "::before").backgroundSize === "100% 2px, 100% 2px, 2px 100%, 2px 100%",
"full-desktop candidate shows a 2px inset frame on all four viewport edges");
await key("a", { ctrlKey: true });
check(selection()?.classList.contains("screenshot-selection-fullscreen") && geometry() === `0px 0px ${innerWidth}px ${innerHeight}px`, "Ctrl+A selects the whole screen");
check(bar().getBoundingClientRect().right === innerWidth - 8 && bar().getBoundingClientRect().bottom === innerHeight - 8,
  "Ctrl+A puts the toolbar inside the bottom-right corner with 8px insets");
await drag(document.querySelector(".screenshot-edge-w")!, 0, 300, 200, 300);
check(geometry() === `200px 0px ${innerWidth - 200}px ${innerHeight}px`, "a full-screen selection can be narrowed from its edge");

await arm([150, 120]);
await pointer(overlay, "pointerdown", 150, 120);
await pointer(overlay, "pointerup", 150, 120);
check(bar().getBoundingClientRect().right === 750 && bar().getBoundingClientRect().bottom === 430 && visible(bar().getBoundingClientRect()),
  "a clicked window keeps the toolbar inside, even with ample room below");
await arm([20, 20]);
await drag(overlay, innerWidth - 180, 0, innerWidth, 100);
check(bar().getBoundingClientRect().right === innerWidth && bar().getBoundingClientRect().top === 106 && visible(bar().getBoundingClientRect()),
  "a top/right-edge drag keeps the toolbar below and within the screen");
await arm([20, 20]);
await pointer(overlay, "pointerdown", innerWidth - 600, innerHeight - 180);
await pointer(overlay, "pointermove", innerWidth, innerHeight - 60);
check(!bar(), "toolbar stays hidden mid-drag");
await pointer(overlay, "pointerup", innerWidth, innerHeight - 60);
check(bar().getBoundingClientRect().bottom === innerHeight - 186 && bar().getBoundingClientRect().right === innerWidth
  && visible(bar().getBoundingClientRect()), "taskbar work area forces the toolbar above a bottom/right-edge drag");
await click(t.shapeEllipse);
check(document.querySelector(".screenshot-properties")!.getBoundingClientRect().bottom === bar().getBoundingClientRect().top - 6,
  "properties open upward when the toolbar is above the selection");
await arm([20, 20]);
await drag(overlay, 0, 0, innerWidth, innerHeight);
check(bar().getBoundingClientRect().right === innerWidth - 8 && bar().getBoundingClientRect().bottom === innerHeight - 8,
  "a full-screen drag falls back inside when neither outside position fits");

// Phase 1: crosshair guide, aspect preset, Tab candidate cycling and repeat last region.
await arm([20, 20]);
await pointer(overlay, "pointermove", 320, 240);
check(document.querySelector<HTMLElement>('[data-testid="screenshot-crosshair"] [data-crosshair="v"]')?.style.transform.includes("320px"),
  "crosshair guide is shown before selection and follows the pointer");
const presetButton = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(".screenshot-preset")].find((node) => node.textContent === text)!;
await act(async () => presetButton("1:1").click());
await drag(overlay, 200, 200, 400, 260);
const square = selection()!;
check(square.style.width === square.style.height && Math.abs(parseFloat(square.style.width) - 200) <= 2,
  "1:1 aspect preset locks dragged selection proportions");
await key("Escape");
await arm([150, 120]);
check(document.querySelector<HTMLElement>(".screenshot-hover")?.style.width === "650px", "window hover starts on the window candidate");
await key("Tab");
check(document.querySelector<HTMLElement>(".screenshot-hover")?.style.width === `${innerWidth}px`, "Tab cycles to the next hover candidate");
await key("Tab", { shiftKey: true });
check(document.querySelector<HTMLElement>(".screenshot-hover")?.style.width === "650px", "Shift+Tab cycles back to the window candidate");
await act(async () => presetButton(t.ratioFree).click());
await drag(overlay, 180, 140, 360, 280);
keepCopyOpen = false;
await key("c", { ctrlKey: true });
await frame();
await arm([20, 20]);
await act(async () => presetButton(t.repeatLast).click());
check(geometry() === "180px 140px 180px 140px", "repeat last restores the most recently completed selection");
await key("Escape");

document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
