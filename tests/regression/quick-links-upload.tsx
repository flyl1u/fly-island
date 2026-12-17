import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { isIslandPickerOpen } from "../../src/lib/islandPicker";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import {
  QUICK_LINKS_ACTIVE_TAB_KEY, QUICK_LINKS_KEY, QUICK_LINKS_TABS_KEY,
} from "../../src/features/quick-links/storage";
import { QUICK_LINK_UPLOAD_BYTES_MAX } from "../../src/features/quick-links/quickLinks";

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

  // The native chooser keeps a picker lock so the island cannot collapse and unmount the editor
  // while the dialog is up; the picked file still lands after the dialog hands focus back.
  const pickerInput = () => document.querySelector<HTMLInputElement>('body > input[type="file"]');
  const uploadSource = reopened.querySelectorAll<HTMLButtonElement>(".quick-links-editor__source")[1]!;
  await click(uploadSource);
  check(isIslandPickerOpen() && pickerInput() !== null
    && pickerInput()!.accept === "image/png,image/jpeg,image/webp,image/gif"
    && island().querySelector(".quick-links-editor") === reopened,
  "点上传弹出系统选择图片对话框期间持有选择器锁定，岛不会自行收起卸载编辑页");

  const pickedCanvas = document.createElement("canvas");
  pickedCanvas.width = 40;
  pickedCanvas.height = 80;
  const pickedContext = pickedCanvas.getContext("2d")!;
  pickedContext.fillStyle = "#22aa66";
  pickedContext.fillRect(0, 0, 40, 80);
  const pickedBlob = await new Promise<Blob>((resolve) => {
    pickedCanvas.toBlob((value) => resolve(value!), "image/png");
  });
  const activePicker = pickerInput()!;
  const transfer = new DataTransfer();
  transfer.items.add(new File([pickedBlob], "picked.png", { type: "image/png" }));
  await act(async () => {
    activePicker.files = transfer.files;
    activePicker.dispatchEvent(new Event("change", { bubbles: true }));
  });
  let uploaded: HTMLImageElement | null = null;
  for (let i = 0; i < 80 && !uploaded; i += 1) {
    await wait(25);
    const image = reopened.querySelector<HTMLImageElement>(".quick-links-editor__stage .quick-link-icon__image");
    if (image && image.getAttribute("src") !== WIDE) uploaded = image;
  }
  const pickedZoom = reopened.querySelector<HTMLInputElement>(".quick-links-editor__zoom")!;
  check(uploaded !== null && (uploaded.getAttribute("src") ?? "").startsWith("data:image/png;base64,")
    && !isIslandPickerOpen() && pickerInput() === null
    && pickedZoom.value === "1" && reopened.querySelector<HTMLButtonElement>(".quick-links-editor__zoom-reset")!.disabled
    && Math.abs(px(uploaded.style.width) - 64) < 0.6 && Math.abs(px(uploaded.style.height) - 128) < 0.6
    && px(uploaded.style.top) === -32,
  "对话框关闭后所选图片生效并替换图标，锁定释放且选择器清理干净，裁剪按新图重置为 1:1 居中");

  const pickedSrc = uploaded!.getAttribute("src");
  await click(uploadSource);
  const cancelPicker = pickerInput();
  await act(async () => { cancelPicker?.dispatchEvent(new Event("cancel")); });
  check(cancelPicker !== null && !isIslandPickerOpen() && pickerInput() === null
    && reopened.querySelector<HTMLImageElement>(".quick-links-editor__stage .quick-link-icon__image")!.getAttribute("src") === pickedSrc,
  "取消选择图片后释放锁定并保留原图标不变");

  await click(uploadSource);
  check(isIslandPickerOpen() && pickerInput() !== null, "再次打开选择器时重新持有锁定");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  await wait(80);
  check(isIslandPickerOpen(), "窗口恢复焦点后先短暂等待可能迟到的文件变更事件");
  await wait(420);
  check(!isIslandPickerOpen() && pickerInput() === null
    && reopened.querySelector<HTMLImageElement>(".quick-links-editor__stage .quick-link-icon__image")!.getAttribute("src") === pickedSrc,
  "未收到变更事件时按取消处理：释放锁定并移除选择器");

  const pickFile = async (file: File) => {
    await click(uploadSource);
    const picker = pickerInput()!;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    await act(async () => {
      picker.files = transfer.files;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const stageSrc = () => reopened.querySelector<HTMLImageElement>(".quick-links-editor__stage .quick-link-icon__image")!.getAttribute("src");
  const uploadErrorText = () => reopened.querySelector(".quick-links-editor__error")?.textContent ?? "";

  await pickFile(new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" }));
  await wait(60);
  check(uploadErrorText().includes("PNG") && stageSrc() === pickedSrc
    && pickerInput() === null && !isIslandPickerOpen(),
  "上传入口拒绝 SVG 等非位图类型并给出格式提示，原图标保持不变");

  await pickFile(new File([new Uint8Array(QUICK_LINK_UPLOAD_BYTES_MAX + 1)], "big.png", { type: "image/png" }));
  await wait(60);
  check(uploadErrorText().includes("8 MB") && stageSrc() === pickedSrc,
  "超过 8 MB 的文件在读取前被拒绝并提示大小上限，原图标保持不变");

  const huge = document.createElement("canvas");
  huge.width = 8193;
  huge.height = 1;
  const hugeContext = huge.getContext("2d")!;
  hugeContext.fillStyle = "#333333";
  hugeContext.fillRect(0, 0, 8193, 1);
  const hugeBlob = await new Promise<Blob>((resolve) => { huge.toBlob((value) => resolve(value!), "image/png"); });
  await pickFile(new File([hugeBlob], "huge.png", { type: "image/png" }));
  for (let i = 0; i < 80 && !uploadErrorText().includes("8192"); i += 1) await wait(25);
  check(uploadErrorText().includes("8192") && stageSrc() === pickedSrc,
  "像素尺寸超过 8192 的图片被拒绝并提示尺寸上限，原图标保持不变");

  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function () { return null; } as typeof HTMLCanvasElement.prototype.getContext;
  try {
    await pickFile(new File([pickedBlob], "canvas.png", { type: "image/png" }));
    await wait(100);
  } finally {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  }
  check(uploadErrorText().includes("PNG") && stageSrc() === pickedSrc
    && island().querySelector(".quick-links-editor") === reopened,
  "Canvas 上下文不可用时读取失败有兜底提示，编辑页保持可用且原图标不变");

  // The custom colour swatch opens the system colour dialog: hold the island while it is up,
  // apply the chosen colour when it commits, and release without changing anything on cancel.
  const customSwatch = reopened.querySelector<HTMLButtonElement>(".quick-links-editor__swatch--custom")!;
  const pickerInputField = reopened.querySelector<HTMLInputElement>(".quick-links-editor__picker")!;
  const hex = () => reopened.querySelector<HTMLInputElement>(".quick-links-editor__hex")!.value;
  const tint = () => reopened.querySelector<HTMLElement>(".quick-links-editor__preview")!.style.getPropertyValue("--ql-editor-tint");
  check(hex() === "#3b3f47", "编辑页初始颜色为链接保存的底色");
  await click(customSwatch);
  check(isIslandPickerOpen() && pickerInputField.type === "color",
    "点自定义色轮弹出系统取色器期间持有选择器锁定，岛不会收起卸载编辑页");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(pickerInputField, "#ff3366");
    pickerInputField.dispatchEvent(new Event("input", { bubbles: true }));
    pickerInputField.dispatchEvent(new Event("change", { bubbles: true }));
  });
  check(!isIslandPickerOpen() && hex() === "#ff3366" && tint() === "#ff3366"
    && customSwatch.getAttribute("aria-pressed") === "true",
  "取色确认后释放锁定，新颜色写入编辑页预览与颜色代码");

  await click(customSwatch);
  check(isIslandPickerOpen(), "再次打开取色器重新持有锁定");
  await act(async () => { pickerInputField.dispatchEvent(new Event("cancel")); });
  check(!isIslandPickerOpen() && hex() === "#ff3366" && tint() === "#ff3366",
  "取消取色释放锁定且保留原来的颜色不变");

  await click(customSwatch);
  check(isIslandPickerOpen(), "取色器打开期间持续锁定");
  await wait(230);
  await act(async () => { window.dispatchEvent(new Event("pointerdown")); });
  check(!isIslandPickerOpen() && hex() === "#ff3366",
  "对话框关闭后的下一次页面交互即释放锁定，颜色不受影响");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
