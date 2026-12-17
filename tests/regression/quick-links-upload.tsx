import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import {
  QUICK_LINKS_ACTIVE_TAB_KEY, QUICK_LINKS_KEY, QUICK_LINKS_TABS_KEY,
} from "../../src/features/quick-links/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");

// A 2:1 wide picture: default should be a centred 1:1 crop filling the tile, not letterboxed.
const canvas = document.createElement("canvas");
canvas.width = 96;
canvas.height = 48;
const context = canvas.getContext("2d")!;
context.fillStyle = "#2266dd";
context.fillRect(0, 0, 96, 48);
context.fillStyle = "#ff5a54";
context.fillRect(0, 0, 48, 48);
const WIDE = canvas.toDataURL("image/png");

localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([{
  id: "pic", name: "图片站", url: "https://pic.example/", tab: "default",
  icon: { source: "upload", value: WIDE }, color: "#3b3f47",
}]));
localStorage.setItem(QUICK_LINKS_TABS_KEY, JSON.stringify([{ id: "default", name: "常用" }]));
localStorage.setItem(QUICK_LINKS_ACTIVE_TAB_KEY, "default");
mockIPC(() => null);

const messages: string[] = [];
const check = (ok: boolean, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const waitImage = async (image: HTMLImageElement) => {
  for (let i = 0; i < 80 && image.style.opacity !== "1"; i += 1) await wait(20);
};
const setRange = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const px = (value: string) => parseFloat(value);
const root = createRoot(document.getElementById("fixture")!);

async function openEditor() {
  const tile = island().querySelector<HTMLElement>(".quick-links-tile__icon")!;
  await act(async () => {
    tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await click(island().querySelector<HTMLButtonElement>(".quick-links-tile__action--edit")!);
  await wait(60);
}

async function run() {
  await act(async () => {
    root.render(
      <StrictMode>
        <I18nProvider>
          <div className="quick-links-island-test"><QuickLinksIslandPanel /></div>
        </I18nProvider>
      </StrictMode>,
    );
  });

  const tile = island().querySelector<HTMLElement>(".quick-links-tile .quick-link-icon")!;
  const tileImage = tile.querySelector<HTMLImageElement>(".quick-link-icon__image")!;
  await waitImage(tileImage);
  const tileWidth = tile.getBoundingClientRect().width;
  check(Math.abs(px(tileImage.style.width) - tileWidth * 2) < 1
    && Math.abs(px(tileImage.style.height) - tileWidth) < 1
    && Math.abs(px(tileImage.style.left) + tileWidth / 2) < 1
    && px(tileImage.style.top) === 0
    && getComputedStyle(tile).overflow === "hidden"
    && getComputedStyle(tile).borderRadius === "50%"
    && getComputedStyle(tileImage).position === "absolute"
    && getComputedStyle(tileImage).padding === "0px"
    && parseInt(getComputedStyle(tile, "::after").zIndex, 10) > 0,
  "上传图片默认 1:1 居中裁剪铺满圆形图标，无留白且玻璃描边在图片之上");

  await openEditor();
  const editor = island().querySelector<HTMLElement>(".quick-links-editor")!;
  const stage = editor.querySelector<HTMLElement>(".quick-links-editor__stage")!;
  const stageIcon = stage.querySelector<HTMLElement>(".quick-link-icon")!;
  const preview = stageIcon.querySelector<HTMLImageElement>(".quick-link-icon__image")!;
  await waitImage(preview);
  const zoom = editor.querySelector<HTMLInputElement>(".quick-links-editor__zoom")!;
  const zoomValue = editor.querySelector<HTMLElement>(".quick-links-editor__zoom-value")!;
  const reset = editor.querySelector<HTMLButtonElement>(".quick-links-editor__zoom-reset")!;
  const hint = editor.querySelector<HTMLElement>(".quick-links-editor__zoom-hint")!;
  check(zoom !== null && zoom.type === "range" && zoom.min === "1" && zoom.max === "3"
    && zoom.step === "0.05" && zoom.value === "1"
    && zoomValue.textContent === "100%" && reset.disabled
    && (hint.textContent ?? "").includes("1:1")
    && Math.abs(px(preview.style.width) - 128) < 0.6
    && Math.abs(px(preview.style.height) - 64) < 0.6
    && Math.abs(px(preview.style.left) + 32) < 0.6
    && px(preview.style.top) === 0,
  "上传后编辑页出现缩放滑块（默认 100% 即 1:1 裁剪），预览与岛上裁剪一致");
  check(stage.classList.contains("quick-links-editor__stage--pannable")
    && getComputedStyle(stage).cursor === "grab",
  "上传图标时预览舞台可拖动调整裁剪位置");

  await setRange(zoom, "2");
  await wait(40);
  check(zoom.value === "2" && zoomValue.textContent === "200%" && !reset.disabled
    && zoom.style.getPropertyValue("--quick-zoom-fill") === "50%"
    && Math.abs(px(preview.style.width) - 256) < 0.6
    && Math.abs(px(preview.style.height) - 128) < 0.6
    && Math.abs(px(preview.style.left) + 96) < 0.6
    && Math.abs(px(preview.style.top) + 32) < 0.6,
  "拖动缩放滑块到 2 倍后图片放大并保持居中裁剪，显示 200%");

  const bounds = stageIcon.getBoundingClientRect();
  const startX = bounds.left + bounds.width / 2;
  const startY = bounds.top + bounds.height / 2;
  await act(async () => {
    stage.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, pointerId: 7, pointerType: "mouse", button: 0, clientX: startX, clientY: startY,
    }));
  });
  check(stage.classList.contains("quick-links-editor__stage--panning")
    && getComputedStyle(stage).cursor === "grabbing",
  "按住预览拖动时进入抓取状态");
  await act(async () => {
    stage.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, pointerId: 7, pointerType: "mouse", clientX: startX + 24, clientY: startY + 8,
    }));
  });
  await act(async () => {
    stage.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, pointerId: 7, pointerType: "mouse", clientX: startX + 24, clientY: startY + 8,
    }));
  });
  await wait(40);
  check(!stage.classList.contains("quick-links-editor__stage--panning")
    && Math.abs(px(preview.style.left) + 72) < 0.8
    && Math.abs(px(preview.style.top) + 24) < 0.8
    && Math.abs(px(preview.style.width) - 256) < 0.6,
  "在预览中拖动图片可平移裁剪区域，位置随拖动变化且不改变缩放");

  await click(editor.querySelector<HTMLButtonElement>(".quick-links-editor__save")!);
  const saved = JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as Array<{
    icon: { source: string; value?: string; zoom?: number; offsetX?: number; offsetY?: number };
  }>;
  check(saved.length === 1 && saved[0]!.icon.source === "upload" && saved[0]!.icon.value === WIDE
    && saved[0]!.icon.zoom === 2 && saved[0]!.icon.offsetX === 0.25 && saved[0]!.icon.offsetY === 0.25,
  "保存后缩放与裁剪偏移写入该图标的存储字段，原图地址保持不变");

  await openEditor();
  const reopened = island().querySelector<HTMLElement>(".quick-links-editor")!;
  const reopenedPreview = reopened.querySelector<HTMLImageElement>(".quick-links-editor__stage .quick-link-icon__image")!;
  await waitImage(reopenedPreview);
  const reopenedZoom = reopened.querySelector<HTMLInputElement>(".quick-links-editor__zoom")!;
  const reopenedReset = reopened.querySelector<HTMLButtonElement>(".quick-links-editor__zoom-reset")!;
  check(reopenedZoom.value === "2"
    && reopened.querySelector(".quick-links-editor__zoom-value")?.textContent === "200%"
    && !reopenedReset.disabled
    && Math.abs(px(reopenedPreview.style.left) + 72) < 0.8
    && Math.abs(px(reopenedPreview.style.top) + 24) < 0.8,
  "重新打开编辑页时恢复上次的缩放与裁剪位置");

  await click(reopenedReset);
  await wait(40);
  check(reopenedZoom.value === "1"
    && reopened.querySelector(".quick-links-editor__zoom-value")?.textContent === "100%"
    && reopenedReset.disabled
    && Math.abs(px(reopenedPreview.style.width) - 128) < 0.6
    && Math.abs(px(reopenedPreview.style.left) + 32) < 0.6
    && px(reopenedPreview.style.top) === 0,
  "点击重置回到默认 100% 的 1:1 居中裁剪");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
