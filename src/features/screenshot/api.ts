// 截图插件的 IPC 收口：命令名与参数名对应 src-tauri/src/screenshot/mod.rs。
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** 冻结帧就绪时 Rust 发出的事件名（与 screenshot/window.rs 的 ARM_EVENT 一致）。 */
const ARM_EVENT = "screenshot-arm";
/** 截图期间原生 Esc 热键转发（screenshot/window.rs 的 ESCAPE_EVENT）。 */
const ESCAPE_EVENT = "screenshot-escape";

/** 对应 screenshot/frame.rs 的 ArmPayload：冻结的显示器（物理像素）与当时的窗口矩形。 */
export type ArmPayload = {
  id: number;
  recording?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 覆盖层定位到这块显示器后的 DPI 缩放。 */
  scale: number;
  /** 冻结时刻光标的屏幕物理坐标。 */
  cursor: [number, number];
  /** 可见窗口 `[左, 上, 右, 下]`，最上层在前。 */
  windows: [number, number, number, number][];
};

/** Matches screenshot/runtime.rs CaptureMode and CaptureCapabilities (protocol v1). */
export type CaptureMode = "screenshot" | "scroll" | "recording";
export type CaptureCapabilities = { version: number; screenshot: boolean; scroll: boolean; recording: boolean };
export const screenshotCapabilities = () => invoke<CaptureCapabilities>("screenshot_capabilities");
export const screenshotOcrInstalled = () => invoke<boolean>("screenshot_ocr_installed");
export const installScreenshotOcr = () => invoke<void>("install_screenshot_ocr");
export const startCaptureTask = (mode: CaptureMode) => invoke<void>("screenshot_start_task", { mode });
export const configureScreenshotPlugin = (enabled: boolean, shortcut: string) => invoke<string>("configure_screenshot_plugin", { enabled, shortcut });
/** 页面加载完成的握手；返回加载期间到达的那次截图。 */
export const screenshotReady = () => invoke<ArmPayload | null>("screenshot_ready");

/** 屏幕像素矩形，和 Rust 侧的 `(x, y, x + width, y + height)` 对应。 */
export type ScreenRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** 打开覆盖层（设置页的「立即截图」也用它）。 */
export async function openScreenshotOverlay(): Promise<void> {
  await invoke("screenshot_open");
}

/** 设置截图快捷键；传空字符串表示关闭。返回实际生效的按键描述。 */
export async function setScreenshotShortcut(shortcut: string): Promise<string> {
  return invoke<string>("set_screenshot_shortcut", { shortcut });
}

/** 原始像素帧：省掉 PNG 解码，前端直接构造 ImageData。 */
export type RawFrame = { width: number; height: number; data: Uint8ClampedArray };

/** 取走冻结帧（`[宽][高][RGBA...]`），每一帧只能取一次。 */
export async function screenshotFrame(id: number): Promise<RawFrame> {
  const buffer = await invoke<ArrayBuffer>("screenshot_frame", { id });
  const view = new DataView(buffer);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  return { width, height, data: new Uint8ClampedArray(buffer, 8) };
}

/** 把标注合成后的 PNG（base64，不含 data: 前缀）放进剪贴板。 */
export async function copyScreenshotPng(pngBase64: string): Promise<void> {
  await invoke("screenshot_copy_png", { pngBase64 });
}

/** 把标注合成后的 PNG 存到「图片\fly-island」，返回保存路径。 */
export async function saveScreenshotPng(pngBase64: string): Promise<string> {
  return invoke<string>("screenshot_save_png", { pngBase64 });
}

/** 写到用户在保存弹窗里指定的路径；可选宽高由原生侧以 Lanczos3 缩放。 */
export async function saveScreenshotPngTo(
  pngBase64: string,
  path: string,
  quality?: number,
  width?: number,
  height?: number,
): Promise<string> {
  return invoke<string>("screenshot_save_png_to", { pngBase64, path, quality, width, height });
}

/** 把截图钉到桌面（或打开提取文字结果窗口），返回窗口 label。origin 是框选区在屏幕上的逻辑坐标（CSS 像素）。 */
export async function pinScreenshotPng(pngBase64: string, origin?: { x: number; y: number }, recognition = false): Promise<string> {
  return invoke<string>("screenshot_pin_image", { pngBase64, recognition, origin: origin ? { x: origin.x, y: origin.y } : null });
}

/** Rich text is escaped and formatted by the OCR document model before copying. */
export async function copyScreenshotDocument(html: string, text: string): Promise<void> {
  await invoke("screenshot_copy_document", { html, text });
}

/** 关闭指定贴图窗口。 */
export async function closePinnedImage(label: string): Promise<void> {
  await invoke("screenshot_pin_close", { label });
}

/** 前端诊断：把关键动作写进 temp/screenshot-trace.log，和 Rust 侧的 pin: 行对着看。 */
export async function traceScreenshot(line: string): Promise<void> {
  try {
    await invoke("screenshot_trace", { line });
  } catch {
    // 诊断日志写不进去就当没发生
  }
}

/** 贴图窗口取自己的本地图片路径（URL 不带参数，路径存在 Rust 托管状态里）。 */
export async function pinnedImageSrc(label: string): Promise<string> {
  return invoke<string>("screenshot_pinned_src", { label });
}

/** 图片就绪后显示贴图：Rust 先锁定框选位置再 show，避免挪位。 */
export async function revealPinnedImage(label: string): Promise<void> {
  await invoke("screenshot_pin_reveal", { label });
}

/** 贴图右键菜单动作（Rust 原生菜单点击后 emit）。 */
export function onPinMenuAction(handler: (action: string) => void): Promise<() => void> {
  return listen<string>("pin-menu-action", (event) => handler(event.payload));
}

/** 弹出系统原生右键菜单（小窗口里 DOM 菜单会被裁掉）。坐标是屏幕物理像素。 */
export async function openPinMenu(
  label: string, x: number, y: number, textSelectable: boolean, shadow: boolean, topmost: boolean, english = false,
): Promise<void> {
  await invoke("screenshot_pin_menu", { label, x, y, textSelectable, shadow, topmost, english });
}

/** 销毁贴图：关闭窗口并删掉临时图片文件。 */
export async function destroyPinnedImage(label: string): Promise<void> {
  await invoke("screenshot_pin_destroy", { label });
}

/** 把一段文本写进剪贴板（走 Rust，WebView 的 navigator.clipboard 不可靠）。 */
export async function copyScreenshotText(text: string): Promise<void> {
  await invoke("screenshot_copy_text", { text });
}

/** 复制贴图图片到剪贴板（Rust 直读临时文件，不经过 WebView canvas）。 */
export async function pinCopyImage(label: string): Promise<void> {
  await invoke("screenshot_pin_copy_image", { label });
}

/** 把贴图另存为用户选择的文件（Rust 直读临时文件）。 */
export async function pinSaveImage(label: string, target: string): Promise<void> {
  await invoke("screenshot_pin_save_image", { label, target });
}

/** 按行识别贴图文字（Rust 直读临时文件），坐标是原图像素。 */
export async function pinOcrLines(label: string): Promise<{ text: string; x: number; y: number; width: number; height: number }[]> {
  const rows = await invoke<[string, number, number, number, number][]>("screenshot_pin_ocr_lines", { label });
  return rows.map(([text, x, y, width, height]) => ({ text, x, y, width, height }));
}

/** 识别 PNG 里的文字（系统自带 OCR，离线）。 */
export async function ocrScreenshotPng(pngBase64: string): Promise<string> {
  return invoke<string>("screenshot_ocr", { pngBase64 });
}
/** 系统已安装的字体族（按名称排序）。 */
export async function screenshotFonts(): Promise<string[]> {
  return invoke<string[]>("screenshot_fonts");
}
/** 按行识别文字，附带每行在原图中的位置（用于把译文画在原文下面）。 */
export async function ocrScreenshotLines(pngBase64: string): Promise<{ text: string; x: number; y: number; width: number; height: number }[]> {
  const rows = await invoke<[string, number, number, number, number][]>("screenshot_ocr_lines", { pngBase64 });
  return rows.map(([text, x, y, width, height]) => ({ text, x, y, width, height }));
}

/** 订阅「冻结帧就绪」事件，返回取消订阅函数。 */
export async function onScreenshotArm(handler: (payload: ArmPayload) => void): Promise<() => void> {
  return listen<ArmPayload>(ARM_EVENT, (event) => handler(event.payload));
}

/** 订阅原生 Esc（WebView 没有键盘焦点时也能收到）。 */
export async function onScreenshotEscape(handler: (id?: number) => void): Promise<() => void> {
  return listen<number>(ESCAPE_EVENT, (event) => handler(event.payload));
}

/** 冻结帧画好之后把覆盖层显示出来并抢到前台。 */
export async function activateScreenshot(id?: number): Promise<void> {
  await invoke("screenshot_activate", { id });
}

/** 关闭覆盖层，并清掉 Rust 侧记住的选区与快捷键状态。 */
export async function dismissScreenshot(id?: number): Promise<void> {
  await invoke("screenshot_dismiss", { id });
}

/** 启动失败时的显示器读数，只进诊断日志。对应 Rust `screenshot/start_failure.rs` 的 `StartFailure`。 */
export type ScreenshotStartFailure = {
  reason: "viewport" | "frame_size" | "other";
  viewportWidth: number;
  viewportHeight: number;
  dpr: number;
  payloadScale: number;
  regionWidth: number;
  regionHeight: number;
  frameWidth?: number;
  frameHeight?: number;
};

export async function failScreenshot(id: number, title: string, message: string, diagnostic?: ScreenshotStartFailure): Promise<void> {
  await invoke("screenshot_failed", { id, title, message, diagnostic });
}

export type PinMeta = { text: string | null; opacity: number; topmost: boolean; shadow: boolean; hidden: boolean };
const EMPTY_PIN_META: PinMeta = { text: null, opacity: 1, topmost: true, shadow: false, hidden: false };
export async function pinMeta(label: string): Promise<PinMeta> {
  const meta = await invoke<PinMeta | null>("screenshot_pin_meta", { label });
  return meta && typeof meta === "object" ? { ...EMPTY_PIN_META, ...meta } : EMPTY_PIN_META;
}
export async function updatePin(label: string, patch: { opacity?: number; topmost?: boolean; shadow?: boolean }): Promise<PinMeta | null> {
  return invoke<PinMeta | null>("screenshot_pin_update", { label, ...patch });
}
export async function setPinHidden(label: string, hidden: boolean): Promise<void> {
  await invoke("screenshot_pin_set_hidden", { label, hidden });
}
export async function pinsShowAll(): Promise<void> { await invoke("screenshot_pins_show_all"); }
export async function pinsHideAll(): Promise<void> { await invoke("screenshot_pins_hide_all"); }
export async function pinsCloseAll(): Promise<void> { await invoke("screenshot_pins_close_all"); }
export async function pinCount(): Promise<number> {
  const value = await invoke<number | null>("screenshot_pin_count");
  return typeof value === "number" ? value : 0;
}
export async function replacePinImage(label: string, pngBase64: string): Promise<void> {
  await invoke("screenshot_pin_replace_image", { label, pngBase64 });
}
export async function pinFromClipboard(): Promise<string> {
  return invoke<string>("screenshot_pin_from_clipboard");
}
export async function setPinsHideOnCapture(value: boolean): Promise<void> {
  await invoke("set_screenshot_pin_hide_on_capture", { value });
}
export type OcrRichLine = { text: string; x: number; y: number; width: number; height: number; charXs: number[] };
export async function pinOcrRich(label: string): Promise<OcrRichLine[]> {
  const rows = await invoke<OcrRichLine[] | null>("screenshot_pin_ocr_rich", { label });
  return Array.isArray(rows) ? rows : [];
}