// Small Canvas helpers split out of annotations.ts so that file stays within the size limit.
import { applyDash, formatNumber, type Annotation, type Dash, type Point } from "./annotations.ts";

export function drawStrokeLine(
  context: CanvasRenderingContext2D,
  points: Point[],
  color: string,
  width: number,
  dash: Dash | undefined,
  scale: number,
) {
  if (points.length < 2) return;
  context.lineWidth = width * scale;
  context.strokeStyle = color;
  applyDash(context, dash, width * scale);
  context.beginPath();
  points.forEach((point, index) =>
    index === 0 ? context.moveTo(point.x * scale, point.y * scale) : context.lineTo(point.x * scale, point.y * scale));
  context.stroke();
}

export type NumberBadge = Extract<Annotation, { kind: "number" }>;

/** Position of the label pill next to a numbered badge; flips left near the right edge. */
export function numberLabelBox(item: NumberBadge, labelWidth: number, canvasCssWidth = Infinity) {
  const height = Math.max(18, Math.round(item.size * 0.85));
  const width = Math.max(height, Math.round(labelWidth)) + 14;
  const gap = Math.max(6, Math.round(item.size * 0.3));
  const rightX = item.at.x + item.size + gap;
  const x = rightX + width <= canvasCssWidth - 4 || item.at.x - gap - width < 0 ? rightX : item.at.x - gap - width;
  return { x, y: item.at.y + item.size / 2 - height / 2, width, height };
}

export function numberLabelFont(size: number) {
  return `${Math.max(12, Math.round(size * 0.52))}px system-ui, sans-serif`;
}

export function drawNumberBadge(context: CanvasRenderingContext2D, item: NumberBadge, s: number) {
  const radius = (item.size / 2) * s;
  const center = { x: item.at.x * s + radius, y: item.at.y * s + radius };
  context.fillStyle = item.color;
  context.beginPath();
  context.arc(center.x, center.y, radius, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#fff";
  context.font = `bold ${Math.round(radius)}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(formatNumber(item.value, item.style), center.x, center.y, radius * 1.65);
  context.textAlign = "left";
  const label = item.label?.trim();
  if (!label) return;
  context.font = numberLabelFont(item.size);
  const measured = context.measureText(label)?.width;
  const textWidth = (measured ? measured / s : label.length * item.size * 0.5);
  const canvasCssWidth = context.canvas ? context.canvas.width / s : Infinity;
  const box = numberLabelBox(item, textWidth, canvasCssWidth);
  context.save();
  context.strokeStyle = item.color;
  context.lineWidth = Math.max(1.5, item.size / 14) * s;
  context.beginPath();
  const fromX = box.x >= item.at.x ? item.at.x + item.size : item.at.x;
  context.moveTo(fromX * s, center.y);
  context.lineTo((box.x >= item.at.x ? box.x : box.x + box.width) * s, center.y);
  context.stroke();
  context.fillStyle = item.color;
  context.beginPath();
  if (typeof context.roundRect === "function") {
    context.roundRect(box.x * s, box.y * s, box.width * s, box.height * s, 6 * s);
  } else {
    context.rect(box.x * s, box.y * s, box.width * s, box.height * s);
  }
  context.fill();
  context.fillStyle = "#fff";
  context.font = numberLabelFont(item.size);
  context.textBaseline = "middle";
  context.fillText(label, (box.x + 7) * s, center.y, (box.width - 10) * s);
  context.restore();
}
