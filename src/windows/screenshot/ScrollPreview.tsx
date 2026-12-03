import { useEffect, useRef } from "react";
import type { Progress } from "../../features/screenshot/scroll/api";
import { paintPreview } from "../../features/screenshot/scroll/paintPreview";
import { clearDocumentImages } from "../../features/screenshot/scroll/renderDocument";

export function ScrollPreview({ progress, placement }: {
  progress: Progress;
  placement: { left: number; bottom: number; width: number; maxHeight: number };
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const enqueue = useRef<(job: { progress: Progress; width: number; height: number }) => void>(() => {});
  const scale = Math.min(placement.width / progress.width, placement.maxHeight / progress.height);
  const width = Math.max(1, Math.round(progress.width * scale));
  const height = Math.max(1, Math.round(progress.height * scale));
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
          target.getContext("2d")?.drawImage(bitmap, 0, 0);
        } catch { /* The session can close while a tile request is in flight. */ }
      }
      painting = false;
    };
    enqueue.current = (job) => { pending = job; if (!painting) void drain(); };
    return () => { disposed = true; clearDocumentImages(); };
  }, []);
  useEffect(() => enqueue.current({ progress, width, height }), [progress, width, height]);
  return <div className="screenshot-scroll-preview" style={{ left: placement.left, bottom: placement.bottom, width: placement.width, height }}>
    <canvas ref={canvas} style={{ width, height }} />
  </div>;
}
