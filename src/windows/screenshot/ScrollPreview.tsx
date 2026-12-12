import { useEffect, useRef } from "react";
import type { Progress } from "../../features/screenshot/scroll/api";
import { paintPreview } from "../../features/screenshot/scroll/paintPreview";
import { clearDocumentImages } from "../../features/screenshot/scroll/renderDocument";

type PreviewPlacement = {
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
  minBottom?: number;
  upwardRoom?: number;
};

export function ScrollPreview({ progress, placement }: {
  progress: Progress;
  placement: PreviewPlacement;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const enqueue = useRef<(job: { progress: Progress; width: number; height: number }) => void>(() => {});
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const scale = Math.min(placement.width / progress.width, placement.maxHeight / progress.height);
  const width = Math.max(1, Math.round(progress.width * scale));
  const height = Math.max(1, Math.round(progress.height * scale));
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  const overflow = Math.max(0, height - (placement.upwardRoom ?? placement.maxHeight));
  const bottom = Math.max(placement.minBottom ?? placement.bottom, placement.bottom - overflow);
  useEffect(() => {
    let disposed = false;
    let painting = false;
    let pending: Parameters<typeof enqueue.current>[0] | null = null;
    const bitmap = document.createElement("canvas");
    const drain = async () => {
      painting = true;
      while (!disposed && pending) {
        const job = pending;
        pending = null;
        try {
          await paintPreview(bitmap, job.progress, job.width, job.height);
          const target = canvas.current;
          if (disposed || !target) break;
          target.width = job.width;
          target.height = job.height;
          const context = target.getContext("2d");
          if (context) {
            context.imageSmoothingEnabled = false;
            context.drawImage(bitmap, 0, 0);
          }
        } catch { /* The session can close while a tile request is in flight. */ }
      }
      painting = false;
    };
    enqueue.current = (job) => { pending = job; if (!painting) void drain(); };
    return () => { disposed = true; clearDocumentImages(); };
  }, []);
  useEffect(() => enqueue.current({ progress, width: pixelWidth, height: pixelHeight }), [progress, pixelWidth, pixelHeight]);
  return <div className="screenshot-scroll-preview" style={{ left: placement.left, bottom, width: placement.width, height }}>
    <canvas ref={canvas} style={{ width: pixelWidth / dpr, height: pixelHeight / dpr, imageRendering: "pixelated" }} />
  </div>;
}
