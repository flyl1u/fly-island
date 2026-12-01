// 截图覆盖层的抓屏与导出：接收冻结帧、裁图、复制/保存、OCR 与划词翻译。
// 只负责「这一层数据」，选区与标注状态在 useScreenshotEditor 里。
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  activateScreenshot,
  copyScreenshotPng,
  copyScreenshotText,
  dismissScreenshot,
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
} from "../../features/screenshot/api";
import { useTranslation } from "../../i18n";
import { overlayWindows } from "../../features/screenshot/geometry";
import { waitForScreenshotViewport } from "../../features/screenshot/displayMetrics";
import { drawAnnotation, measureHeight, measureText, type Point } from "../../features/screenshot/annotations";
import type { Editing } from "./useScreenshotEditor";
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
  /** 底图画布：OCR 与导出都从这里裁。 */
  backdropRef: RefObject<HTMLCanvasElement | null>;
  /** 冻结帧像素：放大镜取色用，会话结束时释放。 */
  frameRef: RefObject<RawFrame | null>;
  /** 窗口矩形缓存，框选时用来吸附。 */
  windowRects: RefObject<ScreenRect[]>;
  /** 新的冻结帧画好后清空标注层；`cursor` 是冻结时光标在覆盖层里的位置。 */
  onArm: (cursor: Point) => void;
  /** 导出完成或取消后收起覆盖层。 */
  onClose: () => void;
  /** 点保存时把合成后的 PNG 交给弹窗（base64）。 */
  onSaveRequest: (png: string) => void;
  /** 贴图失败时给用户的提示。 */
  onPinError: (message: string) => void;
};

export function useScreenshotCapture({
  rect,
  editing,
  canvasRef,
  backdropRef,
  frameRef,
  windowRects,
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
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const busy = useRef(false);
  const latest = useRef(0);
  const fontJob = useRef<Promise<string[]> | null>(null);

  /** 取走冻结帧画进底图（窗口此时仍隐藏），然后显示并抢到前台。 */
  const arm = useCallback(async (payload: ArmPayload) => {
    // 只处理最新一次；迟到的旧事件直接丢掉。
    latest.current = payload.id;
    const region = { x: payload.x, y: payload.y, width: payload.width, height: payload.height };
    try {
      // 取帧和等视口同时进行：同一块屏上视口本来就对，第一次检查就通过。
      const pending = screenshotFrame(payload.id);
      pending.catch(() => {});
      const viewport = await waitForScreenshotViewport(region, payload.scale, () => ({
        width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
      }));
      const frame = await pending;
      if (latest.current !== payload.id) return;
      if (!viewport) throw new Error(t.screenshot.displayNotReady);
      const canvas = backdropRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("backdrop canvas unavailable");
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      context.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
      frameRef.current = frame;
      const ratio = frame.width / viewport.width, ratioY = frame.height / viewport.height;
      const physical = loadScreenshotSettings().windowSnapping
        ? payload.windows.map(([left, top, right, bottom]) => ({ x: left, y: top, width: right - left, height: bottom - top }))
        : [];
      windowRects.current = [...overlayWindows(physical, region, ratio, ratioY),
        { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }];
      // 隐藏的 WebView 可能暂停动画帧：同步提交，不等 requestAnimationFrame 再显示原生窗口。
      flushSync(() => {
        setScale(ratio);
        setScaleY(ratioY);
        setOcrText(null);
        setFailure(null);
        onArm({ x: (payload.cursor[0] - payload.x) / ratio, y: (payload.cursor[1] - payload.y) / ratioY });
      });
      await activateScreenshot();
      fontJob.current ??= screenshotFonts();
      fontJob.current.then((installed) => { if (installed.length > 0) setFonts(installed); })
        .catch(() => { fontJob.current = null; });
    } catch (error) {
      // 已经有更新的一次截图：别把它关掉。
      if (latest.current !== payload.id) return;
      // 不显示一张没有画面的覆盖层：直接结束会话，再按一次快捷键即可。
      void traceScreenshot(`arm failed: ${String(error)}`);
      frameRef.current = null;
      await dismissScreenshot().catch(() => {});
    }
  }, [backdropRef, frameRef, onArm, windowRects, t]);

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
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scaleY));
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) return null;
    context.drawImage(backdrop, Math.round(rect.x * scale), Math.round(rect.y * scaleY), width, height, 0, 0, width, height);
    return output.toDataURL("image/png").split(",")[1] ?? null;
  }, [backdropRef, rect, scale, scaleY]);

  /** 裁底图 + 标注，复制/保存用。 */
  const compose = useCallback((): string | null => {
    const annotation = canvasRef.current;
    const backdrop = backdropRef.current;
    if (!rect || !annotation || !backdrop) return null;
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scaleY));
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) return null;
    context.drawImage(backdrop, Math.round(rect.x * scale), Math.round(rect.y * scaleY), width, height, 0, 0, width, height);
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
  }, [backdropRef, canvasRef, rect, editing, scale, scaleY]);

  const copy = useCallback(async () => {
    const png = compose();
    if (!png || busy.current) return;
    busy.current = true;
    try {
      await copyScreenshotPng(png);
      onClose();
    } catch (error) {
      setFailure(`${t.screenshot.copyFailed}: ${String(error)}`);
    } finally {
      busy.current = false;
    }
  }, [compose, onClose, t]);

  /** 贴图：把合成后的 PNG 钉到桌面，成功就收起截图覆盖层；失败把错误亮在覆盖层上，别只进控制台。 */
  const pin = useCallback(() => {
    void traceScreenshot(`fe: pin clicked rect=${rect ? `${Math.round(rect.width)}x${Math.round(rect.height)}` : "null"}`);
    const png = compose();
    if (!png) {
      setFailure(t.screenshot.pinFailed);
      return;
    }
    if (busy.current) {
      void traceScreenshot("fe: pin skipped (busy)");
      return;
    }
    busy.current = true;
    setFailure(null);
    void pinScreenshotPng(png, rect ?? undefined)
      .then(() => onClose())
      .catch((error) => {
        setFailure(`${t.screenshot.pinFailed}: ${String(error)}`);
        onPinError(String(error));
      })
      .finally(() => { busy.current = false; });
  }, [compose, onClose, onPinError, rect, t]);

  /** 保存改为交给弹窗：先合成 PNG，让用户选路径/尺寸/格式。 */
  const save = useCallback(() => {
    const png = compose();
    if (png) onSaveRequest(png);
  }, [compose, onSaveRequest]);

  const recognize = useCallback(async () => {
    const png = cropRaw();
    if (!png || ocrBusy) return;
    setOcrBusy(true);
    try {
      await pinScreenshotPng(png, undefined, false, true);
      onClose();
    } catch (error) {
      setFailure(t.screenshot.ocrFailed(String(error)));
    } finally {
      setOcrBusy(false);
    }
  }, [cropRaw, ocrBusy, onClose, t]);

  /** 翻译结果在独立图文窗口显示，复用 Fly Island 的服务设置。 */
  const translateInline = useCallback(async () => {
    const png = cropRaw();
    if (!png || busy.current) return;
    busy.current = true;
    try {
      await pinScreenshotPng(png, rect ?? undefined, true);
      onClose();
    } catch (error) {
      setFailure(t.screenshot.translateFailed(String(error)));
    } finally {
      busy.current = false;
    }
  }, [cropRaw, onClose, rect, t]);

  const recognizeAndCopy = useCallback(async () => {
    const png = cropRaw();
    if (!png) return;
    try {
      const text = await ocrScreenshotPng(png);
      if (!text.trim()) return;
      await copyScreenshotText(text);
      onClose();
    } catch (error) {
      setFailure(t.screenshot.ocrFailed(String(error)));
    }
  }, [cropRaw, onClose, t]);

  return { scale, scaleY, fonts, failure, setFailure, ocrText, setOcrText, ocrBusy, copy, save, pin, recognize, translateInline, recognizeAndCopy, close: onClose };
}
