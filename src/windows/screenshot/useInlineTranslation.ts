// 截图选区内原位翻译状态：缓存结果、切换显示/原图、选区变化丢弃、关闭时取消排队请求。
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ocrScreenshotLines, type ScreenRect } from "../../features/screenshot/api";
import { cropPhysicalRect } from "../../features/screenshot/imageQuality";
import { naturalTextLines } from "../../features/screenshot/ocrDocument";
import { translateImageLines, type TranslatedImageLine } from "../../features/screenshot/translation";
import {
  paintTranslatedOverlay,
  resolveInlineTranslationDirection,
} from "../../features/screenshot/inlineTranslation";
import { loadSettings, translateText, translateTextBatch } from "../../features/translation";
import { useTranslation } from "../../i18n";

type InlineTranslationOptions = {
  rect: ScreenRect | null;
  scale: number;
  scaleY: number;
  backdropRef: RefObject<HTMLCanvasElement | null>;
  translationCanvasRef: RefObject<HTMLCanvasElement | null>;
  setFailure: (message: string | null) => void;
};

type CachedTranslation = {
  key: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  lines: TranslatedImageLine[];
};

function rectCacheKey(rect: ScreenRect | null, scale: number, scaleY: number): string {
  if (!rect) return "";
  return `${Math.round(rect.x * scale)},${Math.round(rect.y * scaleY)},${Math.max(1, Math.round(rect.width * scale))},${Math.max(1, Math.round(rect.height * scaleY))}`;
}

export function useInlineTranslation({
  rect,
  scale,
  scaleY,
  backdropRef,
  translationCanvasRef,
  setFailure,
}: InlineTranslationOptions) {
  const { screenshot: t } = useTranslation();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const cache = useRef<CachedTranslation | null>(null);
  const key = rectCacheKey(rect, scale, scaleY);
  const lastKey = useRef(key);

  const clearCanvas = useCallback(() => {
    const canvas = translationCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [translationCanvasRef]);

  const paint = useCallback((width: number, height: number, pixels: Uint8ClampedArray, lines: readonly TranslatedImageLine[]) => {
    const canvas = translationCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    paintTranslatedOverlay(context, pixels, width, height, lines);
  }, [translationCanvasRef]);

  const reset = useCallback(() => {
    generation.current++;
    cache.current = null;
    setActive(false);
    setBusy(false);
    clearCanvas();
  }, [clearCanvas]);

  // 选区大小或位置变化时，取消进行中请求、丢弃缓存译文并退出翻译态。
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    reset();
  }, [key, reset]);

  useEffect(() => () => { generation.current++; }, []);

  const toggle = useCallback(async () => {
    const backdrop = backdropRef.current;
    if (!rect || !backdrop) return;

    if (active) {
      if (busy) {
        // 进行中再点一次：取消排队请求并恢复原图。
        generation.current++;
        setBusy(false);
      }
      setActive(false);
      clearCanvas();
      return;
    }

    // 同一选区已有缓存译文：直接切回译文视图，不重新请求。
    const settings = loadSettings();
    const service = {
      provider: settings.provider,
      baseUrl: settings.provider === "custom" ? settings.customBaseUrl : null,
      model: settings.models[settings.provider] ?? null,
    };
    const translationKey = JSON.stringify([key, settings.direction, service]);
    if (cache.current && cache.current.key === translationKey) {
      setActive(true);
      paint(cache.current.width, cache.current.height, cache.current.pixels, cache.current.lines);
      return;
    }

    const token = ++generation.current;
    const cancelled = () => generation.current !== token;
    const crop = cropPhysicalRect(rect, scale, scaleY, backdrop.width, backdrop.height);
    const { x: cropX, y: cropY, width, height } = crop;

    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    const offCtx = offscreen.getContext("2d");
    if (!offCtx) return;
    offCtx.imageSmoothingEnabled = false;
    offCtx.drawImage(backdrop, cropX, cropY, width, height, 0, 0, width, height);
    const pixels = offCtx.getImageData(0, 0, width, height).data;
    const png = offscreen.toDataURL("image/png").split(",")[1];
    if (!png) return;

    setActive(true);
    setBusy(true);
    setFailure(null);

    try {
      const rawLines = await ocrScreenshotLines(png);
      if (cancelled()) return;
      const source = naturalTextLines(rawLines);
      if (source.length === 0) {
        setActive(false);
        setBusy(false);
        setFailure(t.nothingFound);
        return;
      }

      const direction = resolveInlineTranslationDirection(
        settings.direction,
        source.map((line) => line.text).join("\n"),
      );
      const results: TranslatedImageLine[] = source.map((line) => ({ ...line, translated: "", error: null }));
      await translateImageLines(
        source,
        service.provider,
        { batch: (texts) => translateTextBatch(texts, direction, service), single: (text) => translateText(text, direction, service) },
        (batch) => {
          for (const { index, result } of batch) results[index] = result;
          paint(width, height, pixels, results);
        },
        cancelled,
      );
      if (cancelled()) return;

      const succeeded = results.filter((line) => line.translated && line.error === null);
      const failed = results.find((line) => line.error !== null);
      setBusy(false);
      if (succeeded.length === 0) {
        setActive(false);
        clearCanvas();
        setFailure(t.translateFailed(failed?.error || t.translationEmpty));
        return;
      }
      if (!failed) cache.current = { key: translationKey, width, height, pixels, lines: results };
      if (failed) setFailure(t.translateFailed(failed.error || t.translationEmpty));
    } catch (error) {
      if (cancelled()) return;
      setActive(false);
      setBusy(false);
      clearCanvas();
      setFailure(t.translateFailed(String(error)));
    }
  }, [active, backdropRef, busy, clearCanvas, key, paint, rect, scale, scaleY, setFailure, t]);

  return { active, busy, toggle, reset };
}
