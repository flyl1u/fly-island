// 光标旁的放大镜：放大像素、物理坐标和色值（参照微信截图）。
// 指针移动直接画到画布和文字节点上，不经过 React 状态，整层覆盖不会跟着重渲染。
import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { Point } from "../../features/screenshot/annotations";
import type { RawFrame } from "../../features/screenshot/api";
import { colorAt, formatColor, type ColorFormat } from "../../features/screenshot/selection";
import { useTranslation } from "../../i18n";
import "./ScreenshotMagnifier.css";

/** 放大后每个物理像素占的 CSS 像素；格数取奇数，光标像素正好在正中。 */
const CELL = 6;
const COLUMNS = 25;
const ROWS = 17;
const OFFSET = 18;

/** 当前光标处的色值，按 Ctrl+C 时由覆盖层读取。 */
export type ColorProbe = { text: string };

/** 色值格式在两次截图之间保留（覆盖层窗口常驻）。 */
let rememberedFormat: ColorFormat = "hex";

type Props = {
  backdropRef: RefObject<HTMLCanvasElement | null>;
  frameRef: RefObject<RawFrame | null>;
  scale: number;
  scaleY: number;
  /** 还没框选，或正在拉框 / 拖控制点。 */
  active: boolean;
  /** 冻结时刻的光标位置，鼠标还没动时也能先画出来。 */
  start: Point | null;
  probe: RefObject<ColorProbe>;
};

export function ScreenshotMagnifier({ backdropRef, frameRef, scale, scaleY, active, start, probe }: Props) {
  const { screenshot: t } = useTranslation();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const positionRef = useRef<HTMLSpanElement | null>(null);
  const colorRef = useRef<HTMLSpanElement | null>(null);
  const swatchRef = useRef<HTMLSpanElement | null>(null);
  const point = useRef<Point | null>(start);
  const frameRequest = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  const draw = useCallback(() => {
    frameRequest.current = 0;
    const root = rootRef.current, canvas = canvasRef.current, backdrop = backdropRef.current, frame = frameRef.current;
    const at = point.current;
    if (!root || !canvas || !backdrop || !frame || !at || !activeRef.current) {
      if (root) root.hidden = true;
      return;
    }
    root.hidden = false;
    const px = Math.max(0, Math.min(frame.width - 1, Math.floor(at.x * scale)));
    const py = Math.max(0, Math.min(frame.height - 1, Math.floor(at.y * scaleY)));
    const ratio = window.devicePixelRatio || 1;
    const width = COLUMNS * CELL, height = ROWS * CELL;
    if (canvas.width !== Math.round(width * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
    const context = canvas.getContext("2d");
    if (context) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = false;
      context.fillStyle = "#000";
      context.fillRect(0, 0, width, height);
      const left = px - (COLUMNS - 1) / 2, top = py - (ROWS - 1) / 2;
      // 越界的部分留黑；drawImage 只取画布内的那一块，免得边缘像素被拉伸。
      const sx = Math.max(0, left), sy = Math.max(0, top);
      const sw = Math.min(frame.width, left + COLUMNS) - sx, sh = Math.min(frame.height, top + ROWS) - sy;
      if (sw > 0 && sh > 0) context.drawImage(backdrop, sx, sy, sw, sh, (sx - left) * CELL, (sy - top) * CELL, sw * CELL, sh * CELL);
      const cx = ((COLUMNS - 1) / 2) * CELL, cy = ((ROWS - 1) / 2) * CELL;
      context.fillStyle = "rgba(26, 173, 25, 0.35)";
      context.fillRect(0, cy, width, CELL);
      context.fillRect(cx, 0, CELL, height);
      context.strokeStyle = "#fff";
      context.lineWidth = 1;
      context.strokeRect(cx + 0.5, cy + 0.5, CELL - 1, CELL - 1);
    }
    const color = colorAt(frame.data, frame.width, frame.height, px, py);
    const text = formatColor(color, rememberedFormat);
    probe.current.text = rememberedFormat === "rgb" ? `rgb(${text})` : text;
    if (positionRef.current) positionRef.current.textContent = `(${px}, ${py})`;
    if (colorRef.current) colorRef.current.textContent = rememberedFormat === "rgb" ? `RGB(${text})` : text;
    if (swatchRef.current) swatchRef.current.style.background = formatColor(color, "hex");
    // 默认在光标右下；靠近屏幕右/下边时翻到另一侧。
    const boxWidth = root.offsetWidth || width + 4, boxHeight = root.offsetHeight || height + 48;
    const x = at.x + OFFSET + boxWidth > window.innerWidth ? at.x - OFFSET - boxWidth : at.x + OFFSET;
    const y = at.y + OFFSET + boxHeight > window.innerHeight ? at.y - OFFSET - boxHeight : at.y + OFFSET;
    root.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
  }, [backdropRef, frameRef, probe, scale, scaleY]);

  const schedule = useCallback(() => {
    if (!frameRequest.current) frameRequest.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => { point.current = { x: event.clientX, y: event.clientY }; schedule(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Shift" || event.repeat || !activeRef.current) return;
      rememberedFormat = rememberedFormat === "hex" ? "rgb" : "hex";
      schedule();
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("keydown", onKey);
      if (frameRequest.current) cancelAnimationFrame(frameRequest.current);
      frameRequest.current = 0;
    };
  }, [schedule]);

  // 新一轮截图：从冻结时的光标位置开始画。
  useEffect(() => { if (start) point.current = start; }, [start]);
  // 同步画一次：刚显示时隐藏窗口里的动画帧可能还没恢复。
  useEffect(() => { draw(); }, [active, start, draw]);

  return (
    <div ref={rootRef} className="screenshot-magnifier" style={{ width: COLUMNS * CELL + 4 }} hidden aria-hidden="true">
      <canvas ref={canvasRef} className="screenshot-magnifier-zoom" style={{ width: COLUMNS * CELL, height: ROWS * CELL }} />
      <div className="screenshot-magnifier-info">
        <span ref={positionRef} />
        <span className="screenshot-magnifier-color"><span ref={swatchRef} className="screenshot-magnifier-swatch" /><span ref={colorRef} /></span>
        <span className="screenshot-magnifier-hint">{t.magnifierHint}</span>
      </div>
    </div>
  );
}
