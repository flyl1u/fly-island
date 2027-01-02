// Watermark drawing shared by screenshot exports and document exports (never used for OCR/barcode input).
import type { ScreenshotSettings } from "./storage.ts";

export type WatermarkView = { offsetX?: number; offsetY?: number; fullWidth?: number; fullHeight?: number };
export type WatermarkImage = { image: CanvasImageSource; width: number; height: number } | null;

export function formatWatermarkTime(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function watermarkCaption(
  settings: Pick<ScreenshotSettings, "watermarkType" | "watermarkText">,
  now: Date = new Date(),
): string {
  if (settings.watermarkType === "time") return formatWatermarkTime(now);
  if (settings.watermarkType === "text") return settings.watermarkText.trim() || "Fly Island";
  return "";
}

export type WatermarkPlacement = { x: number; y: number };

/** Top-left positions in full-output coordinates for corner or tiled placement. */
export function watermarkPlacements(
  fullWidth: number, fullHeight: number, mode: "corner" | "tile", boxWidth: number, boxHeight: number,
): WatermarkPlacement[] {
  const width = Math.max(1, fullWidth), height = Math.max(1, fullHeight);
  const margin = Math.max(6, Math.round(Math.min(width, height) * 0.02));
  if (mode === "tile") {
    const stepX = Math.max(boxWidth + Math.max(24, Math.round(width * 0.08)), 40);
    const stepY = Math.max(boxHeight + Math.max(24, Math.round(height * 0.08)), 40);
    const placements: WatermarkPlacement[] = [];
    const limit = 200;
    let row = 0;
    for (let y = margin; y + boxHeight <= height && placements.length < limit; y += stepY, row += 1) {
      const shift = row % 2 === 0 ? 0 : Math.round(stepX / 2);
      for (let x = margin + shift; x + boxWidth <= width && placements.length < limit; x += stepX) {
        placements.push({ x, y });
      }
    }
    return placements.length ? placements : [{ x: margin, y: margin }];
  }
  return [{ x: Math.max(4, width - boxWidth - margin), y: Math.max(4, height - boxHeight - margin) }];
}

export type WatermarkOptions = { image?: WatermarkImage; view?: WatermarkView; now?: Date };

/**
 * Draws the configured watermark onto `context` whose content represents `width` x `height`
 * pixels at (offsetX, offsetY) inside a full `fullWidth` x `fullHeight` output.
 */
export function drawWatermark(
  context: CanvasRenderingContext2D, width: number, height: number,
  settings: ScreenshotSettings, options: WatermarkOptions = {},
): void {
  if (!settings.watermarkEnabled || width <= 0 || height <= 0) return;
  const view = options.view ?? {};
  const fullWidth = Math.max(1, view.fullWidth ?? width);
  const fullHeight = Math.max(1, view.fullHeight ?? height);
  const offsetX = view.offsetX ?? 0;
  const offsetY = view.offsetY ?? 0;
  const margin = Math.max(6, Math.round(Math.min(fullWidth, fullHeight) * 0.02));
  context.save();
  try {
    if (settings.watermarkType === "image") {
      const source = options.image;
      if (!source || !source.width || !source.height) return;
      const scale = Math.min(1, (fullWidth * 0.22) / source.width);
      const drawWidth = Math.max(16, Math.round(source.width * scale));
      const drawHeight = Math.max(8, Math.round(source.height * scale));
      const placements = watermarkPlacements(fullWidth, fullHeight, settings.watermarkMode, drawWidth, drawHeight);
      context.globalAlpha = 0.72;
      for (const spot of placements) {
        const x = spot.x - offsetX, y = spot.y - offsetY;
        if (x + drawWidth < 0 || y + drawHeight < 0 || x > width || y > height) continue;
        context.drawImage(source.image, x, y, drawWidth, drawHeight);
      }
      return;
    }
    const caption = watermarkCaption(settings, options.now ?? new Date());
    if (!caption) return;
    const fontSize = Math.max(12, Math.round(Math.min(fullWidth, fullHeight) * 0.032));
    context.font = `600 ${fontSize}px "Microsoft YaHei", "Segoe UI", sans-serif`;
    context.textBaseline = "top";
    const measured = context.measureText(caption);
    const boxWidth = Math.max(24, Math.ceil(measured.width));
    const boxHeight = Math.ceil(fontSize * 1.25);
    const placements = watermarkPlacements(fullWidth, fullHeight, settings.watermarkMode, boxWidth, boxHeight);
    context.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
    context.lineJoin = "round";
    context.strokeStyle = "rgba(0, 0, 0, 0.35)";
    context.fillStyle = "rgba(255, 255, 255, 0.78)";
    for (const spot of placements) {
      const x = spot.x - offsetX, y = spot.y - offsetY;
      if (x + boxWidth + margin < 0 || y + boxHeight + margin < 0 || x - margin > width || y - margin > height) continue;
      context.strokeText(caption, x, y);
      context.fillText(caption, x, y);
    }
  } finally {
    context.restore();
  }
}
