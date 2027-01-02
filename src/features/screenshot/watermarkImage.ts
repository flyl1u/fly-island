import { loadWatermarkImage } from "./api";
import type { ScreenshotSettings } from "./storage";
import type { WatermarkImage } from "./watermark";

const pending = new Map<string, Promise<WatermarkImage>>();
const ready = new Map<string, Exclude<WatermarkImage, null>>();

/** Loads the configured watermark image once via a bounded PNG payload from Rust. */
export function preloadWatermarkImage(path: string | null): Promise<WatermarkImage> {
  if (!path) return Promise.resolve(null);
  const existing = pending.get(path);
  if (existing) return existing;
  const promise = loadWatermarkImage(path).then((base64) => new Promise<WatermarkImage>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const entry = { image, width: image.naturalWidth, height: image.naturalHeight };
      ready.set(path, entry);
      resolve(entry);
    };
    image.onerror = () => { pending.delete(path); reject(new Error("watermark image load failed")); };
    image.src = `data:image/png;base64,${base64}`;
  })).catch(() => null);
  pending.set(path, promise);
  return promise;
}

export async function ensureWatermarkImage(settings: ScreenshotSettings): Promise<WatermarkImage> {
  if (!settings.watermarkEnabled || settings.watermarkType !== "image") return null;
  return preloadWatermarkImage(settings.watermarkImagePath);
}

/** Already loaded watermark image for synchronous screenshot composition. */
export function watermarkImageSync(settings: ScreenshotSettings): WatermarkImage {
  if (!settings.watermarkEnabled || settings.watermarkType !== "image" || !settings.watermarkImagePath) return null;
  return ready.get(settings.watermarkImagePath) ?? null;
}

export async function primeWatermarkImage(path: string): Promise<boolean> {
  return (await preloadWatermarkImage(path)) !== null;
}
