// 选区的几何运算：拉框、按控制点缩放（可越过对边翻转）、整体移动，以及光标处的取色。
// 坐标都是覆盖层里的 CSS 像素；纯函数，单测在 tests/unit/screenshot-selection.test.mjs。
import type { Point } from "./annotations";
import type { ScreenRect } from "./api";

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

/** 两点拉出的选区，限制在 `width × height` 的屏幕内。 */
export function rectFromPoints(a: Point, b: Point, width: number, height: number): ScreenRect {
  const left = clamp(Math.min(a.x, b.x), width), right = clamp(Math.max(a.x, b.x), width);
  const top = clamp(Math.min(a.y, b.y), height), bottom = clamp(Math.max(a.y, b.y), height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * 拖控制点缩放：只动这个点所在的边，其余边固定。边条只改宽或只改高；
 * 拖过对边时选区翻转过去（和微信一致），而不是卡在对边上。
 */
export function resizeSelection(origin: ScreenRect, handle: Handle, dx: number, dy: number, width: number, height: number): ScreenRect {
  let left = origin.x, top = origin.y;
  let right = origin.x + origin.width, bottom = origin.y + origin.height;
  if (handle.includes("w")) left += dx;
  if (handle.includes("e")) right += dx;
  if (handle.includes("n")) top += dy;
  if (handle.includes("s")) bottom += dy;
  return rectFromPoints({ x: left, y: top }, { x: right, y: bottom }, width, height);
}

/** 整体移动，贴住屏幕边缘不出界。 */
export function moveSelection(origin: ScreenRect, dx: number, dy: number, width: number, height: number): ScreenRect {
  return {
    x: Math.max(0, Math.min(width - origin.width, origin.x + dx)),
    y: Math.max(0, Math.min(height - origin.height, origin.y + dy)),
    width: origin.width,
    height: origin.height,
  };
}

/** 松手后保证选区至少 `minimum` 见方，翻转到极限时不至于丢掉选区。 */
export function ensureMinimum(rect: ScreenRect, minimum: number, width: number, height: number): ScreenRect {
  const w = Math.min(width, Math.max(minimum, rect.width)), h = Math.min(height, Math.max(minimum, rect.height));
  return { x: Math.max(0, Math.min(width - w, rect.x)), y: Math.max(0, Math.min(height - h, rect.y)), width: w, height: h };
}

export function isFullScreen(rect: ScreenRect, width: number, height: number): boolean {
  return rect.x <= 1 && rect.y <= 1 && rect.width >= width - 2 && rect.height >= height - 2;
}

export type ColorFormat = "hex" | "rgb";
export type Rgb = [number, number, number];

/** RGBA 帧里 `(x, y)` 处的颜色；越界时取最近的边缘像素。 */
export function colorAt(data: Uint8ClampedArray, frameWidth: number, frameHeight: number, x: number, y: number): Rgb {
  const px = Math.max(0, Math.min(frameWidth - 1, Math.floor(x)));
  const py = Math.max(0, Math.min(frameHeight - 1, Math.floor(y)));
  const offset = (py * frameWidth + px) * 4;
  return [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0];
}

export function formatColor([red, green, blue]: Rgb, format: ColorFormat): string {
  if (format === "rgb") return `${red}, ${green}, ${blue}`;
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
