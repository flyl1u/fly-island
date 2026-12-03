import type { Direction } from "../translation/directions";
import type { TranslatedImageLine } from "./translation";

export type ImageBox = { x: number; y: number; width: number; height: number };
export type Rgb = [number, number, number];
export type SampledColors = { bg: string; fg: string; bgRgb: Rgb; fgRgb: Rgb };
export type TextLayout = { fontSize: number; lineHeight: number; lines: string[] };

const SYSTEM_UI_FONT = '"Microsoft YaHei UI", "Segoe UI", system-ui, -apple-system, sans-serif';

type DetectedLang = "zh" | "en" | "ja" | "ko" | "ru" | "ar" | "th" | "hi" | "he" | null;

function isHan(code: number): boolean {
  return (
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x20000 && code <= 0x323af)
  );
}

function isKana(code: number): boolean {
  return (
    (code >= 0x3040 && code <= 0x309f) ||
    (code >= 0x30a0 && code <= 0x30ff) ||
    (code >= 0xff66 && code <= 0xff9f)
  );
}

function isHangul(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3130 && code <= 0x318f) ||
    (code >= 0xac00 && code <= 0xd7af)
  );
}

function isLatinLetter(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x00c0 && code <= 0x024f)
  );
}

/** Detect the dominant script/language of recognized screenshot text. */
export function detectPrimaryLanguage(text: string): DetectedLang {
  let han = 0, kana = 0, hangul = 0, cyrillic = 0, arabic = 0, thai = 0, devanagari = 0, hebrew = 0;
  let latinWords = 0;
  let inLatin = false;

  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (isLatinLetter(code)) {
      if (!inLatin) {
        latinWords++;
        inLatin = true;
      }
      continue;
    }
    inLatin = false;
    if (isKana(code)) kana++;
    else if (isHangul(code)) hangul++;
    else if (isHan(code)) han++;
    else if (code >= 0x0400 && code <= 0x04ff) cyrillic++;
    else if (code >= 0x0600 && code <= 0x06ff) arabic++;
    else if (code >= 0x0e00 && code <= 0x0e7f) thai++;
    else if (code >= 0x0900 && code <= 0x097f) devanagari++;
    else if (code >= 0x0590 && code <= 0x05ff) hebrew++;
  }

  const latinWeight = latinWords * 1.5;
  if (kana > 0 && kana + han >= latinWeight) return "ja";
  if (hangul > 0 && hangul >= latinWeight) return "ko";
  if (han > 0 && (latinWords === 0 || han >= latinWeight)) return "zh";
  if (cyrillic > 0 && cyrillic >= latinWeight) return "ru";
  if (arabic > 0 && arabic >= latinWeight) return "ar";
  if (thai > 0 && thai >= latinWeight) return "th";
  if (devanagari > 0 && devanagari >= latinWeight) return "hi";
  if (hebrew > 0 && hebrew >= latinWeight) return "he";
  if (latinWords > 0) return "en";
  return null;
}

function parseDirection(direction: Direction): [string, string] {
  if (direction === "auto") return ["auto", "auto"];
  if (direction === "zh-en") return ["zh-CN", "en"];
  if (direction === "en-zh") return ["en", "zh-CN"];
  const parts = direction.split(direction.includes("/") ? "/" : "-");
  return [parts[0] ?? "auto", parts[1] ?? "auto"];
}

/**
 * Resolve translation direction from Fly Island's setting:
 * if source is already in the configured target language, flip to English (for Chinese target)
 * or Chinese (for any other target).
 */
export function resolveInlineTranslationDirection(configured: Direction, sampleText: string): Direction {
  const [source, target] = parseDirection(configured);
  const effectiveTarget =
    target !== "auto" ? target : source === "zh-CN" || source === "zh-TW" ? "en" : "zh-CN";
  const targetIsChinese = effectiveTarget === "zh-CN" || effectiveTarget === "zh-TW";
  const primary = detectPrimaryLanguage(sampleText);

  if (targetIsChinese && primary === "zh") return "auto/en";
  if (!targetIsChinese && primary !== null && primary === effectiveTarget) return "auto/zh-CN";
  if (configured === "auto") return effectiveTarget === "en" ? "auto/en" : "auto/zh-CN";
  return configured;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

function dominantClusterMedian(samples: Rgb[], fallback: Rgb): Rgb {
  if (samples.length === 0) return fallback;
  const buckets = new Map<number, Rgb[]>();
  let bestBucket: Rgb[] = [];
  for (const rgb of samples) {
    const key = ((rgb[0] >> 4) << 8) | ((rgb[1] >> 4) << 4) | (rgb[2] >> 4);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(rgb);
    if (list.length > bestBucket.length) bestBucket = list;
  }
  return [
    median(bestBucket.map((c) => c[0])),
    median(bestBucket.map((c) => c[1])),
    median(bestBucket.map((c) => c[2])),
  ];
}

function colorDistance(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.hypot(dr, dg, db);
}

function rgbCss(rgb: Rgb): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

/** Sample background color from the ring outside a text box and text color from highest-contrast interior pixels. */
export function sampleLineColors(
  pixels: Uint8ClampedArray,
  imageWidth: number,
  imageHeight: number,
  box: ImageBox,
): SampledColors {
  const x0 = Math.max(0, Math.min(imageWidth - 1, Math.floor(box.x)));
  const y0 = Math.max(0, Math.min(imageHeight - 1, Math.floor(box.y)));
  const x1 = Math.max(x0 + 1, Math.min(imageWidth, Math.ceil(box.x + box.width)));
  const y1 = Math.max(y0 + 1, Math.min(imageHeight, Math.ceil(box.y + box.height)));

  const read = (x: number, y: number): Rgb => {
    const offset = (y * imageWidth + x) * 4;
    return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
  };

  const bgSamples: Rgb[] = [];
  const ringPad = 2;
  const rx0 = Math.max(0, x0 - ringPad);
  const ry0 = Math.max(0, y0 - ringPad);
  const rx1 = Math.min(imageWidth - 1, x1 - 1 + ringPad);
  const ry1 = Math.min(imageHeight - 1, y1 - 1 + ringPad);
  const stepX = Math.max(1, Math.floor((rx1 - rx0 + 1) / 80));
  const stepY = Math.max(1, Math.floor((ry1 - ry0 + 1) / 40));

  for (let x = rx0; x <= rx1; x += stepX) {
    if (y0 > 0) bgSamples.push(read(x, ry0));
    if (y0 > 1 && ry0 + 1 < y0) bgSamples.push(read(x, ry0 + 1));
    if (y1 < imageHeight) bgSamples.push(read(x, ry1));
    if (y1 + 1 < imageHeight && ry1 - 1 >= y1) bgSamples.push(read(x, ry1 - 1));
  }
  for (let y = y0; y < y1; y += stepY) {
    if (x0 > 0) bgSamples.push(read(rx0, y));
    if (x1 < imageWidth) bgSamples.push(read(rx1, y));
  }
  if (bgSamples.length === 0) {
    for (let x = x0; x < x1; x += stepX) {
      bgSamples.push(read(x, y0), read(x, y1 - 1));
    }
  }
  const bgRgb = dominantClusterMedian(bgSamples, [255, 255, 255]);

  const boxW = x1 - x0;
  const boxH = y1 - y0;
  const stride = Math.max(1, Math.floor(Math.sqrt((boxW * boxH) / 1600)));
  const interior: { rgb: Rgb; dist: number }[] = [];
  let maxDist = 0;
  for (let y = y0; y < y1; y += stride) {
    for (let x = x0; x < x1; x += stride) {
      const rgb = read(x, y);
      const dist = colorDistance(rgb, bgRgb);
      if (dist > maxDist) maxDist = dist;
      interior.push({ rgb, dist });
    }
  }

  const threshold = Math.max(36, maxDist * 0.55);
  const fgCandidates = interior.filter((item) => item.dist >= threshold).map((item) => item.rgb);
  const luma = 0.299 * bgRgb[0] + 0.587 * bgRgb[1] + 0.114 * bgRgb[2];
  const fallbackFg: Rgb = luma >= 128 ? [25, 25, 25] : [255, 255, 255];
  let fgRgb = fgCandidates.length > 0 ? dominantClusterMedian(fgCandidates, fallbackFg) : fallbackFg;
  if (colorDistance(fgRgb, bgRgb) < 42) fgRgb = fallbackFg;

  return { bg: rgbCss(bgRgb), fg: rgbCss(fgRgb), bgRgb, fgRgb };
}

function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  measureWidth: (sample: string, fontSize: number) => number,
): string[] {
  const tokens = text.split(/(\s+)/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  const pushToken = (token: string) => {
    const candidate = current ? current + token : token.trimStart();
    if (candidate && measureWidth(candidate, fontSize) <= maxWidth) {
      current = candidate;
      return;
    }
    if (current.trim()) {
      lines.push(current.trimEnd());
      current = "";
    }
    const trimmed = token.trimStart();
    if (!trimmed) return;
    if (measureWidth(trimmed, fontSize) <= maxWidth) {
      current = trimmed;
      return;
    }
    // Character-level wrap for CJK or long unbroken words.
    for (const ch of trimmed) {
      const next = current + ch;
      if (current && measureWidth(next, fontSize) > maxWidth) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
  };

  for (const token of tokens) pushToken(token);
  if (current.trim()) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [text];
}

/** Fit translated text into a bounding box: shrink from line height first, then wrap inside box height if needed. */
export function layoutTranslatedText(
  text: string,
  boxWidth: number,
  boxHeight: number,
  measureWidth: (sample: string, fontSize: number) => number,
): TextLayout {
  const clean = text.trim();
  const safeW = Math.max(8, boxWidth);
  const safeH = Math.max(8, boxHeight);
  const maxFont = Math.max(8, Math.round(safeH * 0.88));
  const minSingleLine = Math.max(8, Math.round(safeH * 0.45));

  for (let size = maxFont; size >= minSingleLine; size--) {
    if (measureWidth(clean, size) <= safeW) {
      return { fontSize: size, lineHeight: Math.round(size * 1.15), lines: [clean] };
    }
  }

  const multiStart = Math.max(8, Math.floor(safeH / 1.9));
  for (let size = multiStart; size >= 8; size--) {
    const lineHeight = Math.max(size + 1, Math.round(size * 1.15));
    const lines = wrapText(clean, safeW, size, measureWidth);
    if (lines.length * lineHeight <= safeH + 2) {
      return { fontSize: size, lineHeight, lines };
    }
  }

  const fallbackSize = Math.max(8, Math.min(minSingleLine, Math.floor(safeH * 0.75)));
  const fallbackLineHeight = Math.max(fallbackSize + 1, Math.round(fallbackSize * 1.15));
  const maxLines = Math.max(1, Math.floor(safeH / fallbackLineHeight));
  const wrapped = wrapText(clean, safeW, fallbackSize, measureWidth).slice(0, maxLines);
  return { fontSize: fallbackSize, lineHeight: fallbackLineHeight, lines: wrapped };
}

/** Paint in-place translated lines onto the overlay translation canvas. */
export function paintTranslatedOverlay(
  context: CanvasRenderingContext2D,
  sourcePixels: Uint8ClampedArray,
  width: number,
  height: number,
  lines: readonly TranslatedImageLine[],
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);

  const measureWidth = (sample: string, fontSize: number) => {
    context.font = `${fontSize}px ${SYSTEM_UI_FONT}`;
    return context.measureText(sample).width;
  };

  for (const line of lines) {
    if (!line.translated || line.error !== null) continue;
    if (line.width <= 0 || line.height <= 0) continue;

    const colors = sampleLineColors(sourcePixels, width, height, line);
    const pad = 2;
    const fillX = Math.max(0, Math.floor(line.x) - pad);
    const fillY = Math.max(0, Math.floor(line.y) - pad);
    const fillRight = Math.min(width, Math.ceil(line.x + line.width) + pad);
    const fillBottom = Math.min(height, Math.ceil(line.y + line.height) + pad);
    const fillW = Math.max(1, fillRight - fillX);
    const fillH = Math.max(1, fillBottom - fillY);

    context.save();
    context.fillStyle = colors.bg;
    context.fillRect(fillX, fillY, fillW, fillH);

    context.beginPath();
    context.rect(fillX, fillY, fillW, fillH);
    context.clip();

    const layout = layoutTranslatedText(line.translated, line.width, line.height, measureWidth);
    context.fillStyle = colors.fg;
    context.font = `${layout.fontSize}px ${SYSTEM_UI_FONT}`;
    context.textBaseline = "middle";
    context.textAlign = "left";

    const totalH = layout.lines.length * layout.lineHeight;
    const startY = line.y + (line.height - totalH) / 2 + layout.lineHeight / 2;
    for (let i = 0; i < layout.lines.length; i++) {
      context.fillText(layout.lines[i], line.x, startY + i * layout.lineHeight);
    }
    context.restore();
  }
}
