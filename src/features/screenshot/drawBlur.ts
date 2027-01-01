import type { Point } from "./annotations";
import { blurBounds, type BlurAnnotation } from "./blurGeometry.ts";

function maskPath(item: BlurAnnotation, box: ReturnType<typeof blurBounds>, scale: number) {
  const path = new Path2D();
  if ("from" in item) {
    path.rect(box.x * scale, box.y * scale, box.width * scale, box.height * scale);
    return path;
  }
  const radius = item.brushWidth * scale / 2;
  item.points.forEach((point, index) => {
    const x = point.x * scale, y = point.y * scale;
    path.moveTo(x + radius, y);
    path.arc(x, y, radius, 0, Math.PI * 2);
    const previous = item.points[index - 1];
    if (!previous) return;
    const x0 = previous.x * scale, y0 = previous.y * scale;
    const dx = x - x0, dy = y - y0;
    const length = Math.hypot(dx, dy);
    if (!length) return;
    // Join round dabs with clockwise quads so all overlaps are filled by the same winding rule.
    const nx = dy * radius / length, ny = -dx * radius / length;
    path.moveTo(x0 + nx, y0 + ny);
    path.lineTo(x + nx, y + ny);
    path.lineTo(x - nx, y - ny);
    path.lineTo(x0 - nx, y0 - ny);
    path.closePath();
  });
  return path;
}

type PixelBox = { x: number; y: number; width: number; height: number };

function edgeSlices(start: number, length: number, limit: number) {
  const edge = Math.max(0, -start);
  const from = Math.max(0, start);
  const count = Math.min(limit, start + length) - from;
  const after = length - edge - count;
  return [
    ...(edge ? [{ from: 0, count: 1, at: 0, length: edge }] : []),
    { from, count, at: edge, length: count },
    ...(after ? [{ from: limit - 1, count: 1, at: edge + count, length: after }] : []),
  ];
}

/** Repeat the closest outer pixel so the mask stays opaque at the image edge. */
function sourceCrop(source: HTMLCanvasElement, box: PixelBox): [HTMLCanvasElement, number, number, number, number] {
  const { x, y, width, height } = box;
  if (x >= 0 && y >= 0 && x + width <= source.width && y + height <= source.height) {
    return [source, x, y, width, height];
  }
  const padded = document.createElement("canvas");
  padded.width = width;
  padded.height = height;
  const context = padded.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  for (const h of edgeSlices(x, width, source.width)) {
    for (const v of edgeSlices(y, height, source.height)) {
      context.drawImage(source, h.from, v.from, h.count, v.count, h.at, v.at, h.length, v.length);
    }
  }
  return [padded, 0, 0, width, height];
}

export function drawBlur(
  context: CanvasRenderingContext2D,
  item: BlurAnnotation,
  source: HTMLCanvasElement,
  offset: Point,
  scale: number,
  scaleY: number,
) {
  if (item.kind === "solid") {
    context.save();
    context.fillStyle = item.color ?? "#000000";
    context.fill(maskPath(item, blurBounds(item), scale));
    context.restore();
    return;
  }
  const box = blurBounds(item);
  // Coordinates are in source pixels here. Clip before sampling so long documents only process
  // the part of a mark within the current viewport or export strip.
  const x = Math.round((box.x + offset.x) * scale);
  const y = Math.round((box.y + offset.y) * scaleY);
  const right = Math.min(source.width, Math.round((box.x + box.width + offset.x) * scale));
  const bottom = Math.min(source.height, Math.round((box.y + box.height + offset.y) * scaleY));
  const left = Math.max(0, x), top = Math.max(0, y);
  if (!(right > left && bottom > top)) return;

  context.save();
  context.clip(maskPath(item, box, scale));
  const draw = (image: ReturnType<typeof sourceCrop>, area: PixelBox) => {
    context.drawImage(...image, area.x - offset.x * scale, (area.y / scaleY - offset.y) * scale,
      area.width, area.height * scale / scaleY);
  };
  if (item.kind === "gaussian") {
    const radius = item.size * Math.min(scale, scaleY);
    const pad = Math.ceil(radius * 3);
    const area = { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad };
    context.filter = `blur(${radius}px)`;
    draw(sourceCrop(source, area), area);
  } else {
    const block = Math.max(2, Math.round(item.size * scale));
    const blockY = Math.max(2, Math.round(item.size * scaleY));
    const gridX = x + Math.floor((left - x) / block) * block;
    const gridY = y + Math.floor((top - y) / blockY) * blockY;
    const columns = Math.ceil((right - gridX) / block);
    const rows = Math.ceil((bottom - gridY) / blockY);
    const area = { x: gridX, y: gridY, width: columns * block, height: rows * blockY };
    const small = document.createElement("canvas");
    small.width = columns;
    small.height = rows;
    small.getContext("2d")?.drawImage(...sourceCrop(source, area), 0, 0, columns, rows);
    context.imageSmoothingEnabled = false;
    draw([small, 0, 0, columns, rows], area);
  }
  context.restore();
}
