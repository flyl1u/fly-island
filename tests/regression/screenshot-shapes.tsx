import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { armScreenshot, takeFrame } from "./screenshotArm";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
// Keep annotation pixel samples independent of the computer running this baseline fixture.
Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
const lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem("fly-island-locale", lang);
const t = TRANSLATIONS[lang].screenshot;
mockWindows("screenshot");
let exported = "";
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "screenshot_frame") return takeFrame(payload);
  if (command === "screenshot_fonts") return ["Segoe UI"];
  if (command === "screenshot_copy_png") { exported = String(args.pngBase64); return Promise.reject("test keeps editor open"); }
  return null;
}, { shouldMockEvents: true });
HTMLElement.prototype.setPointerCapture = () => {};
const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push(`${ok ? "PASS" : "FAIL"} ${label}`);
const pointer = async (target: Element, type: string, x: number, y: number) => {
  await act(async () => { target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 })); });
};
const drag = async (target: Element, x: number, y: number, toX: number, toY: number) => {
  await pointer(target, "pointerdown", x, y); await pointer(target, "pointermove", toX, toY); await pointer(target, "pointerup", toX, toY);
};
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label)!;
const click = async (label: string) => { await act(async () => button(label).click()); };
const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<I18nProvider><ScreenshotWindow /></I18nProvider>));
await act(async () => {
  await armScreenshot({ width: innerWidth, height: innerHeight, paint: (rgba, width) => {
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = Math.floor((i / 4 % width) / 32) % 2 ? 224 : 32;
      rgba[i + 3] = 255;
    }
  } });
  await new Promise((resolve) => setTimeout(resolve, 50));
});
await drag(document.querySelector(".screenshot-overlay")!, 40, 40, 940, 560);
await click(t.shapeRect);
const canvas = document.querySelector<HTMLCanvasElement>(".screenshot-canvas")!;
const pixel = (x: number, y: number) => [...canvas.getContext("2d")!.getImageData(x, y, 1, 1).data];
const fill = () => document.querySelector<HTMLInputElement>(`[aria-label="${t.fillShape}"]`)!;
const node = (key: string) => document.querySelector<HTMLElement>(`.screenshot-node[data-node="${key}"]`)!;
const bounds = () => [node("nw").style.left, node("nw").style.top, node("se").style.left, node("se").style.top].join(" ");
await drag(canvas, 100, 100, 280, 220);
await drag(canvas, 100, 160, 100, 160);
check(document.querySelectorAll(".screenshot-node").length === 8, "click existing rectangle in shape tool exposes eight handles");
check(pixel(140, 110)[3] === 0 && !fill().checked, "existing outline starts unfilled");
await act(async () => fill().click());
check(pixel(140, 110)[3] === 255, "fill checkbox paints the existing rectangle interior");
await act(async () => fill().click());
check(pixel(140, 110)[3] === 0, "uncheck restores the same rectangle to outline");
const beforeWheel = bounds();
await act(async () => canvas.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100 })));
const widths = document.querySelector<HTMLElement>(`[aria-label="${t.lineWidthLabel}"]`)!;
check(widths.title === t.lineWidth(4) && widths.querySelector("[aria-pressed=true]")?.getAttribute("aria-label") === `${t.lineWidthLabel} 3`
  && bounds() === beforeWheel, "plain wheel changes selected line width, keeps geometry and shows the nearest size step");
await drag(node("se"), 280, 220, 320, 240);
check(node("se").style.left === "315px" && node("se").style.top === "235px", "corner handle resizes existing rectangle");
await drag(node("e"), 320, 170, 350, 190);
check(node("se").style.left === "345px" && node("se").style.top === "235px", "edge handle adjusts width independently");
await drag(canvas, 100, 170, 120, 185);
check(node("nw").style.left === "115px" && node("nw").style.top === "110px", "drag existing outline moves annotation rather than screenshot region");
await click("#4D96FF"); await click(t.dashDashed);
await click(t.shapeEllipse);
check(bounds() === "115px 110px 365px 250px", "shape conversion keeps selected geometry");
await act(async () => fill().click());
check(pixel(180, 140).join(",") === "77,150,255,255", "converted ellipse preserves edited color and supports fill");
await act(async () => fill().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Delete" })));
check(document.querySelectorAll(".screenshot-node").length === 0 && pixel(180, 140)[3] === 0, "Del deletes selected shape even after using fill checkbox");
if (fill().checked) await act(async () => fill().click());
await drag(canvas, 430, 140, 590, 300);
await drag(canvas, 430, 220, 430, 220);
check(document.querySelectorAll(".screenshot-node").length === 8 && pixel(470, 180)[3] === 0, "existing ellipse can be reselected without switching tools");
await act(async () => fill().click());
check(pixel(470, 180)[3] === 255, "existing ellipse becomes a solid color block");

await click(t.toolBlur);
const effect = async (label: string) => {
  const choice = [...document.querySelectorAll<HTMLButtonElement>(".screenshot-chip-label")].find((node) => node.textContent === label)!;
  await act(async () => choice.click());
};
await effect(t.gaussianBlur);
await click(`${t.blurStrength} 4`);
await drag(canvas, 80, 320, 240, 410);
const edge = () => pixel(98, 325);
const mild = edge()[0];
await drag(canvas, 138, 365, 138, 365);
await click(`${t.blurStrength} 24`);
check(mild < edge()[0] && edge()[0] > 90 && edge()[0] < 160 && edge()[3] === 255,
  "Gaussian strength changes the existing boxed blur and blends detail smoothly");
check(pixel(98, 275)[3] === 0, "boxed blur remains clipped to the selected area");
await click(t.blurBrush);
await drag(canvas, 265, 325, 395, 385);
check(pixel(290, 317)[3] === 255 && pixel(290, 347)[3] === 0, "Gaussian brush follows a continuous narrow path");
await effect(t.toolMosaic);
await click(`${t.brushSize} 56`);
await drag(canvas, 440, 400, 575, 450);
check(pixel(455, 380)[3] === 255 && pixel(454, 380).join() === pixel(455, 380).join() && pixel(455, 415)[3] === 0,
  "mosaic brush leaves readable flat cells only inside the brush stroke");
await click(t.undo);
check(pixel(455, 380)[3] === 0 && pixel(290, 317)[3] === 255, "one undo removes the last whole blur stroke");

await click(t.toolNumber);
await click("#FF5E5B");
await pointer(canvas, "pointerdown", 680, 120); await pointer(canvas, "pointerup", 680, 120);
await pointer(canvas, "pointerdown", 760, 120); await pointer(canvas, "pointerup", 760, 120);
const secondBadge = canvas.getContext("2d")!.getImageData(720, 80, 28, 28).data.join(",");
await click(t.undo);
await pointer(canvas, "pointerdown", 760, 120); await pointer(canvas, "pointerup", 760, 120);
const readdedBadge = canvas.getContext("2d")!.getImageData(720, 80, 28, 28).data.join(",");
check(readdedBadge === secondBadge, "undoing a number restores the sequence counter instead of incrementing past it");
await pointer(canvas, "pointerdown", 774, 134); await pointer(canvas, "pointerup", 774, 134);
check(document.querySelectorAll(".screenshot-node").length === 4, "selecting a number badge exposes four corner resize handles");
const seBefore = node("se").getBoundingClientRect();
await drag(node("se"), seBefore.x + 5, seBefore.y + 5, seBefore.x + 25, seBefore.y + 25);
const seLarger = node("se").getBoundingClientRect();
check(seLarger.x > seBefore.x + 15 && seLarger.y > seBefore.y + 15, "dragging a number corner handle outward enlarges the badge");
await drag(node("se"), seLarger.x + 5, seLarger.y + 5, seLarger.x - 25, seLarger.y - 25);
const seSmaller = node("se").getBoundingClientRect();
check(seSmaller.x < seBefore.x - 3 && seSmaller.y < seBefore.y - 3, "dragging a number corner handle inward shrinks the badge");

await click(t.complete);
const image = new Image(); image.src = `data:image/png;base64,${exported}`;
await image.decode();
const copyCanvas = document.createElement("canvas"); copyCanvas.width = image.width; copyCanvas.height = image.height;
const context = copyCanvas.getContext("2d")!; context.drawImage(image, 0, 0);
check([...context.getImageData(470, 180, 1, 1).data].join(",") === pixel(470, 180).join(","), "export contains filled annotation, not selection handles");
check([...context.getImageData(290, 317, 1, 1).data].join() === pixel(290, 317).join(), "copy includes the Gaussian brush as shown");
document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
