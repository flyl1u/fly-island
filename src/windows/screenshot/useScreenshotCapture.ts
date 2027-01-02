// 截图覆盖层的抓屏与导出：接收冻结帧、裁图、复制/保存、OCR 与划词翻译。
// 只负责「这一层数据」，选区与标注状态在 useScreenshotEditor 里。
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  activateScreenshot,
  copyScreenshotPng,
  copyScreenshotText,
  dismissScreenshot,
  failScreenshot,
  ocrScreenshotPng,
  onScreenshotArm,
  screenshotFrame,
  screenshotReady,
  pinScreenshotPng,
  screenshotFonts,
  traceScreenshot,
  type ArmPayload,
  type RawFrame,
  type ScreenRect,
  type ScreenshotStartFailure,
} from "../../features/screenshot/api";
import { useTranslation } from "../../i18n";
import { overlayWindows } from "../../features/screenshot/geometry";
import { detectPanelRect, snapCandidates } from "../../features/screenshot/panelRegion";
import { rememberLastRegion } from "../../features/screenshot/lastRegion";
import { cropPhysicalRect } from "../../features/screenshot/imageQuality";
import { waitForScreenshotViewport } from "../../features/screenshot/displayMetrics";
import { drawAnnotation, measureHeight, measureText, type Point } from "../../features/screenshot/annotations";
import type { Editing } from "./useScreenshotEditor";
import { useInlineTranslation } from "./useInlineTranslation";
import { loadScreenshotSettings } from "../../features/screenshot/storage";

/** 系统字体列表取不到时的兜底。 */
export const FALLBACK_FONTS = ["Microsoft YaHei", "SimSun", "SimHei", "KaiTi", "Segoe UI", "Consolas"];

export type CaptureState = ReturnType<typeof useScreenshotCapture>;

type CaptureOptions = {
  /** 当前选区：坐标是覆盖层里的 CSS 像素，标注层也用它。 */
  rect: ScreenRect | null;
  editing: Editing | null;
  /** 标注层画布，导出时叠在底图上。 */
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** 原位译文层画布，位于底图与标注层之间。 */
  translationCanvasRef: RefObject<HTMLCanvasElement | null>;
  /** 底图画布：OCR 与导出都从这里裁。 */
  backdropRef: RefObject<HTMLCanvasElement | null>;
  /** 冻结帧像素：放大镜取色用，会话结束时释放。 */
  frameRef: RefObject<RawFrame | null>;
  /** 窗口矩形缓存，框选时用来吸附。 */
  windowRects: RefObject<ScreenRect[]>;
  /** 每个顶层窗口对应的子控件矩形（CSS 像素）。 */
  childRects?: RefObject<ScreenRect[][]>;
  /** 新的冻结帧画好后清空标注层；`cursor` 是冻结时光标在覆盖层里的位置。 */
  onArm: (cursor: Point, id: number, payload: ArmPayload) => void;
  /** 导出完成或取消后收起覆盖层。 */
  onClose: (id?: number) => void;
  /** 点保存时把合成后的 PNG 交给弹窗（base64）。 */
  onSaveRequest: (png: string) => void;
  /** 贴图失败时给用户的提示。 */
  onPinError: (message: string) => void;
};

export function useScreenshotCapture({
  rect,
  editing,
  canvasRef,
  translationCanvasRef,
  backdropRef,
  frameRef,
  windowRects,
  childRects,
  onArm,
  onClose,
  onSaveRequest,
  onPinError,
}: CaptureOptions) {
  const t = useTranslation();
  const [scale, setScale] = useState(1);
  const [scaleY, setScaleY] = useState(1);
  const [fonts, setFonts] = useState<string[]>(FALLBACK_FONTS);
  const [failure, setFailure] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const translation = useInlineTranslation({ rect, scale, scaleY, backdropRef, translationCanvasRef, setFailure });
  const resetTranslation = translation.reset;
  const busy = useRef<number | null>(null);
  const latest = useRef(0);
  const monitor = useRef<Point | null>(null);
  const fontJob = useRef<Promise<string[]> | null>(null);
  const topRects = useRef<ScreenRect[]>([]);
  const ratioRef = useRef({ x: 1, y: 1 });

  /** Hover candidates under `point`: smallest child control → panel → window → full monitor. */
  const candidatesAt = useCallback((point: Point): ScreenRect[] => {
    if (!loadScreenshotSettings().windowSnapping) return [];
    const tops = topRects.current.slice(0, -1);
    const topIndex = tops.findIndex((rect) => point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height);
    const top = topIndex >= 0 ? tops[topIndex] : undefined;
    const frame = frameRef.current;
    const panel = frame ? detectPanelRect(frame, point, ratioRef.current.x, ratioRef.current.y, top) : null;
    return snapCandidates(point, tops, childRects?.current ?? [], panel, { width: window.innerWidth, height: window.innerHeight });
  }, [childRects, frameRef]);

  /** 取走冻结帧画进底图（窗口此时仍隐藏），然后显示并抢到前台。 */
  const arm = useCallback(async (payload: ArmPayload) => {
    // 只处理最新一次；迟到的旧事件直接丢掉。
    if (payload.id <= latest.current) return;
    latest.current = payload.id;
    const region = { x: payload.x, y: payload.y, width: payload.width, height: payload.height };
    let reason: ScreenshotStartFailure["reason"] = "other";
    let frameSize: { frameWidth: number; frameHeight: number } | undefined;
    try {
      // 取帧和等视口同时进行：同一块屏上视口本来就对，第一次检查就通过。
      const pending = screenshotFrame(payload.id);
      pending.catch(() => {});
      const viewport = await waitForScreenshotViewport(region, payload.scale, () => ({
        width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
      }));
      const frame = await pending;
      if (latest.current !== payload.id) return;
      frameSize = { frameWidth: frame.width, frameHeight: frame.height };
      if (!viewport) { reason = "viewport"; throw new Error(t.screenshot.displayNotReady); }
      if (frame.width !== region.width || frame.height !== region.height) { reason = "frame_size"; throw new Error(t.screenshot.displayNotReady); }
      const canvas = backdropRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("backdrop canvas unavailable");
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      context.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
      frameRef.current = frame;
      monitor.current = region;
      const ratio = frame.width / viewport.width, ratioY = frame.height / viewport.height;
      ratioRef.current = { x: ratio, y: ratioY };
      const physical = payload.windows.map(([left, top, right, bottom]) => ({ x: left, y: top, width: right - left, height: bottom - top }));
      const fullscreen = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
      topRects.current = [...overlayWindows(physical, region, ratio, ratioY), fullscreen];
      if (childRects) {
        childRects.current = (payload.children ?? []).map((group) => group.map(([left, top, right, bottom]) => ({
          x: (left - region.x) / ratio, y: (top - region.y) / ratioY,
          width: (right - left) / ratio, height: (bottom - top) / ratioY,
        })));
      }
      windowRects.current = loadScreenshotSettings().windowSnapping ? topRects.current : [fullscreen];
      // 隐藏的 WebView 可能暂停动画帧：同步提交，不等 requestAnimationFrame 再显示原生窗口。
      flushSync(() => {
        setScale(ratio);
        setScaleY(ratioY);
        setOcrBusy(false);
        setFailure(null);
        resetTranslation();
        onArm({ x: (payload.cursor[0] - payload.x) / ratio, y: (payload.cursor[1] - payload.y) / ratioY }, payload.id, payload);
      });
      await activateScreenshot(payload.id);
      fontJob.current ??= screenshotFonts();
      fontJob.current.then((installed) => { if (installed.length > 0) setFonts(installed); })
        .catch(() => { fontJob.current = null; });
    } catch (error) {
      // 已经有更新的一次截图：别把它关掉。
      if (latest.current !== payload.id) return;
      // 不显示一张没有画面的覆盖层：直接结束会话，再按一次快捷键即可。
      void traceScreenshot(`arm failed: ${String(error)}`);
      frameRef.current = null;
      const diagnostic: ScreenshotStartFailure = {
        reason, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, dpr: window.devicePixelRatio,
        payloadScale: payload.scale, regionWidth: region.width, regionHeight: region.height, ...frameSize,
      };
      await failScreenshot(payload.id, t.screenshot.captureStartFailed, String(error), diagnostic)
        .catch(() => dismissScreenshot(payload.id).catch(() => {}));
    }
  }, [backdropRef, childRects, frameRef, onArm, resetTranslation, windowRects, t]);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void onScreenshotArm((payload) => void arm(payload))
      .then((off) => {
        // listen() 是异步的：若在 resolve 前 effect 已清理，必须立刻退订，否则会残留重复的监听器。
        if (cancelled) { off(); return; }
        dispose = off;
        void screenshotReady().then((pending) => { if (!cancelled && pending) void arm(pending); }).catch(() => {});
      })
      .catch(() => {});
    return () => { cancelled = true; dispose?.(); };
  }, [arm]);

  /** 裁底图（不含标注），OCR 用。 */
  const cropRaw = useCallback((): string | null => {
    const backdrop = backdropRef.current;
    if (!rect || !backdrop) return null;
    const crop = cropPhysicalRect(rect, scale, scaleY, backdrop.width, backdrop.height);
    const output = document.createElement("canvas");
    output.width = crop.width;
    output.height = crop.height;
    const context = output.getContext("2d");
    if (!context) return null;
    context.imageSmoothingEnabled = false;
    context.drawImage(backdrop, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return output.toDataURL("image/png").split(",")[1] ?? null;
  }, [backdropRef, rect, scale, scaleY]);

  /** 裁底图 + 标注，复制/保存用。 */
  const compose = useCallback((): string | null => {
    const annotation = canvasRef.current;
    const backdrop = backdropRef.current;
    if (!rect || !annotation || !backdrop) return null;
    const crop = cropPhysicalRect(rect, scale, scaleY, backdrop.width, backdrop.height);
    const output = document.createElement("canvas");
    output.width = crop.width;
    output.height = crop.height;
    const context = output.getContext("2d");
    if (!context) return null;
    context.imageSmoothingEnabled = false;
    context.drawImage(backdrop, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    if (translation.active && translationCanvasRef.current) {
      context.drawImage(translationCanvasRef.current, 0, 0, crop.width, crop.height);
    }
    context.drawImage(annotation, 0, 0);
    if (editing?.value.trim()) {
      const text = editing.value.trim();
      context.save();
      context.scale(1, scaleY / scale);
      drawAnnotation(context, { ...editing, kind: "text", text,
        w: measureText(text, editing.size, editing.font, editing.bold, editing.italic),
        h: measureHeight(text, editing.size) }, scale);
      context.restore();
    }
    return output.toDataURL("image/png").split(",")[1] ?? null;
  }, [backdropRef, canvasRef, translationCanvasRef, translation.active, rect, editing, scale, scaleY]);

  const copy = useCallback(async () => {
    const id = latest.current;
    if (busy.current === id) return;
    const png = compose();
    if (!png) return;
    busy.current = id;
    try {
      await copyScreenshotPng(png);
      if (rect) rememberLastRegion(rect, { width: window.innerWidth, height: window.innerHeight });
      onClose(id);
    } catch (error) {
      if (latest.current === id) setFailure(`${t.screenshot.copyFailed}: ${String(error)}`);
    } finally {
      if (busy.current === id) busy.current = null;
    }
  }, [compose, onClose, rect, t]);

  /** 贴图：把合成后的 PNG 钉到桌面，成功就收起截图覆盖层；失败把错误亮在覆盖层上，别只进控制台。 */
  const pin = useCallback(() => {
    const id = latest.current;
    void traceScreenshot(`fe: pin clicked rect=${rect ? `${Math.round(rect.width)}x${Math.round(rect.height)}` : "null"}`);
    const png = compose();
    if (!png) {
      setFailure(t.screenshot.pinFailed);
      return;
    }
    if (busy.current === id) {
      void traceScreenshot("fe: pin skipped (busy)");
      return;
    }
    busy.current = id;
    setFailure(null);
    void pinScreenshotPng(png, rect ?? undefined)
      .then(() => {
        if (rect) rememberLastRegion(rect, { width: window.innerWidth, height: window.innerHeight });
        onClose(id);
      })
      .catch((error) => {
        if (latest.current === id) setFailure(`${t.screenshot.pinFailed}: ${String(error)}`);
        onPinError(String(error));
      })
      .finally(() => { if (busy.current === id) busy.current = null; });
  }, [compose, onClose, onPinError, rect, t]);

  /** 保存改为交给弹窗：先合成 PNG，让用户选路径/尺寸/格式。 */
  const save = useCallback(() => {
    const png = compose();
    if (png) onSaveRequest(png);
  }, [compose, onSaveRequest]);

  const recognize = useCallback(async () => {
    const id = latest.current;
    const png = cropRaw();
    if (!png || ocrBusy) return;
    setOcrBusy(true);
    try {
      await pinScreenshotPng(png, undefined, true);
      onClose(id);
    } catch (error) {
      if (latest.current === id) setFailure(t.screenshot.ocrFailed(String(error)));
    } finally {
      if (latest.current === id) setOcrBusy(false);
    }
  }, [cropRaw, ocrBusy, onClose, t]);

  /** 原位翻译：直接画在选区译文层上，再点切回原图。 */
  const translateInline = translation.toggle;

  const recognizeAndCopy = useCallback(async () => {
    const id = latest.current;
    const png = cropRaw();
    if (!png) return;
    try {
      const text = await ocrScreenshotPng(png);
      if (!text.trim()) return;
      await copyScreenshotText(text);
      onClose(id);
    } catch (error) {
      if (latest.current === id) setFailure(t.screenshot.ocrFailed(String(error)));
    }
  }, [cropRaw, onClose, t]);

  const physicalRect = (selection: ScreenRect) => {
    const left = Math.round(selection.x * scale);
    const top = Math.round(selection.y * scaleY);
    return [
      (monitor.current?.x ?? 0) + left,
      (monitor.current?.y ?? 0) + top,
      Math.round((selection.x + selection.width) * scale) - left,
      Math.round((selection.y + selection.height) * scaleY) - top,
    ];
  };
  return {
    scale, scaleY, physicalRect, fonts, failure, setFailure, ocrBusy,
    translationActive: translation.active, translationBusy: translation.busy, resetTranslation,
    copy, save, pin, recognize, translateInline, recognizeAndCopy, candidatesAt, close: () => onClose(),
  };
}
