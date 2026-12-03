import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotOcrWindow } from "../../src/windows/screenshot-ocr/ScreenshotOcrWindow";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const query = new URLSearchParams(location.search), lang = query.get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem("fly-island-locale", lang);
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: query.get("theme") ?? "dark" }));
const t = TRANSLATIONS[lang].screenshot;
mockWindows("pinned-image-ocr-test");

const fixture = document.createElement("canvas");
fixture.width = query.has("dense") ? 2200 : 720;
fixture.height = 1000;
const paint = fixture.getContext("2d")!;
paint.fillStyle = "#fff";
paint.fillRect(0, 0, fixture.width, 1000);
paint.fillStyle = "#111";
paint.font = "40px sans-serif";
paint.fillText("微信电脑端截图", 40, 70);
paint.font = "20px sans-serif";
paint.fillText("Left column", 60, 150);
paint.fillText("Right column", 400, 150);
paint.fillText("Bottom paragraph", 60, 830);
(Reflect.get(window, "__TAURI_INTERNALS__") as { convertFileSrc: (path: string) => string }).convertFileSrc = () => fixture.toDataURL();

let recognized = 0, revealed = 0, destroyed = 0, copied = "";
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "screenshot_pinned_src") return "C:/test/document.png";
  if (command === "screenshot_pin_ocr_lines") {
    recognized++;
    return [
      ["微 信 电 脑 端", 40, 30, 220, 48],
      ["截 图", 270, 32, 120, 46],
      ["Left column", 60, 125, 220, 25],
      ["Right column", 400, 127, 240, 25],
      ["Bottom paragraph", 60, 805, 400, 25],
    ];
  }
  if (command === "screenshot_pin_reveal") { revealed++; return null; }
  if (command === "screenshot_pin_destroy") { destroyed++; return null; }
  if (command === "screenshot_copy_text") { copied = String(args.text); return null; }
  return null;
}, { shouldMockEvents: true });

const messages: string[] = [];
const check = (ok: unknown, label: string) => messages.push((ok ? "PASS " : "FAIL ") + label);
const settle = async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
};

const root = createRoot(document.getElementById("root")!);
await act(async () => root.render(<StrictMode><I18nProvider><ScreenshotOcrWindow /></I18nProvider></StrictMode>));
await settle();

const main = document.querySelector<HTMLElement>(".shot-ocr")!;
const titleButtons = [...document.querySelectorAll<HTMLButtonElement>(".shot-ocr-title button")];
const imagePane = document.querySelector<HTMLElement>(".shot-ocr-image-pane")!;
const img = document.querySelector<HTMLImageElement>(".shot-ocr-image-frame img")!;
const textPane = document.querySelector<HTMLElement>(".shot-ocr-text-pane")!;
const editor = document.querySelector<HTMLElement>(".shot-ocr-editor")!;
const rows = [...editor.querySelectorAll<HTMLElement>("[data-ocr-line]")];
const footerButtons = [...document.querySelectorAll<HTMLButtonElement>(".shot-ocr-footer button")];

check(recognized === 1 && revealed === 1, "StrictMode performs one OCR job and reveals once loaded");
check(getComputedStyle(main).backgroundColor === "rgb(255, 255, 255)" && getComputedStyle(textPane).backgroundColor === "rgb(247, 247, 247)",
  "result window stays fixed light with #F7F7F7 text panel regardless of island theme");
check(titleButtons.length === 3 && !!document.querySelector(".shot-ocr-title[data-tauri-drag-region]"),
  "thin titlebar has drag region with pin, minimize and close only");

const paneRect = imagePane.getBoundingClientRect();
const imgRect = img.getBoundingClientRect();
const naturalAspect = fixture.width / fixture.height;
const renderedAspect = imgRect.width / Math.max(1, imgRect.height);
check(imgRect.width > 10 && imgRect.height > 10 && imgRect.width <= paneRect.width + 1 && imgRect.height <= paneRect.height + 1
  && Math.abs(naturalAspect - renderedAspect) < 0.08,
"left image fits completely inside pane with original aspect ratio");

const textRect = textPane.getBoundingClientRect();
if (innerWidth > 560) {
  check(Math.abs(textRect.width - 280) <= 2 && textRect.left >= paneRect.right - 1, "wide layout puts ~280px text panel on the right");
} else {
  check(textRect.top >= paneRect.bottom - 1, "narrow layout stacks image above text panel");
}

const editorStyle = getComputedStyle(editor);
check(editorStyle.fontSize === "14px" && Math.abs(parseFloat(editorStyle.lineHeight) - 22.4) < 0.5 && editor.isContentEditable,
  "plain editable text uses 14px font size and 1.6 line height without borders");
check(rows.length === 3 && rows[0].textContent === "微信电脑端截图" && rows[1].textContent === "Left column Right column",
  "CJK fragments join without spaces while English fragments keep one space");

const markers = [...document.querySelectorAll<HTMLElement>(".shot-ocr-source-line")];
await act(async () => { rows[1].dispatchEvent(new MouseEvent("mousemove", { bubbles: true })); });
check(markers[1]?.classList.contains("active"), "hovering a text line gently highlights its matching box on the image");
await act(async () => { editor.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); });
check(!markers[1]?.classList.contains("active"), "leaving text panel clears image highlight");

check(footerButtons.length === 1 && footerButtons[0].textContent === t.copyOcr, "bottom bar has only a single Copy button");

// Edit text and copy full text when nothing is selected
rows[2].textContent = "Edited bottom paragraph";
await act(async () => { footerButtons[0].click(); });
check(copied === "微信电脑端截图\nLeft column Right column\nEdited bottom paragraph" && footerButtons[0].textContent === t.copied,
  "copy without selection copies full edited plain text and briefly shows Copied");

// Select substring inside editor and copy only the selection
const selection = window.getSelection()!;
const range = document.createRange();
range.setStart(rows[0].firstChild!, 0);
range.setEnd(rows[0].firstChild!, 4);
selection.removeAllRanges();
selection.addRange(range);
await act(async () => { footerButtons[0].click(); });
check(copied === "微信电脑", "copy with selection copies only the selected text");
selection.removeAllRanges();

const allControls = [...document.querySelectorAll<HTMLElement>(".shot-ocr-title button, .shot-ocr-footer button")];
check(allControls.every((node) => {
  const rect = node.getBoundingClientRect();
  return rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
}), "all controls remain reachable at this viewport and DPI");

// Hovering each titlebar button (including top-right close) anchors its custom tooltip tightly beneath the button without native title tooltips.
check(titleButtons.every((btn) => !btn.hasAttribute("title")), "titlebar buttons avoid native title tooltips that Windows can misplace");
for (const [index, expected] of [
  [0, t.pinMenuAlwaysOnTop],
  [1, t.minimizeWindow],
  [2, t.close],
] as const) {
  const btn = titleButtons[index];
  await act(async () => { btn.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); });
  const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
  const btnRect = btn.getBoundingClientRect();
  const tipRect = tip?.getBoundingClientRect();
  const horizontalGap = tipRect
    ? Math.max(0, tipRect.left - btnRect.right, btnRect.left - tipRect.right)
    : Infinity;
  const centerOffset = tipRect
    ? Math.abs((tipRect.left + tipRect.right) / 2 - (btnRect.left + btnRect.right) / 2)
    : Infinity;
  check(
    !!tip && tip.textContent === expected && !!tipRect
      && tipRect.left >= 7 && tipRect.right <= innerWidth - 7
      && tipRect.top >= btnRect.bottom + 4 && tipRect.top <= btnRect.bottom + 12
      && tipRect.bottom <= innerHeight - 7
      && horizontalGap === 0 && centerOffset <= tipRect.width / 2 + 4,
    `tooltip for "${expected}" hugs its titlebar button inside the viewport`,
  );
}
await act(async () => {
  titleButtons[2].dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null }));
});
check(!document.querySelector('[role="tooltip"]'), "leaving the close button hides its tooltip");

await act(async () => titleButtons[2].click());
check(destroyed === 1, "closing the result window releases its temporary image");

document.getElementById("results")!.textContent = messages.join("\n");
document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
if (query.has("preview")) document.getElementById("results")!.style.display = "none";
