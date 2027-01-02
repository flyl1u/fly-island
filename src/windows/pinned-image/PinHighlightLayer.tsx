import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { replacePinImage } from "../../features/screenshot/api";

type Point = { x: number; y: number };

/** Yellow translucent highlighter strokes drawn over a pin; each stroke is composited into the PNG. */
export function PinHighlightLayer({ label, active, width, height, imageRef, onError }: {
  label: string;
  active: boolean;
  width: number;
  height: number;
  imageRef: RefObject<HTMLImageElement | null>;
  onError: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Point[][]>([]);
  const current = useRef<Point[] | null>(null);
  const [version, setVersion] = useState(0);
  const painting = useRef(false);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255, 214, 0, 0.45)";
    ctx.lineWidth = Math.max(4, canvas.height * 0.04);
    const all = current.current ? [...strokes.current, current.current] : strokes.current;
    for (const stroke of all) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x * canvas.width, stroke[0].y * canvas.height);
      for (let i = 1; i < stroke.length; i += 1) ctx.lineTo(stroke[i].x * canvas.width, stroke[i].y * canvas.height);
      if (stroke.length === 1) { ctx.lineTo(stroke[0].x * canvas.width + 1, stroke[0].y * canvas.height); }
      ctx.stroke();
    }
  }, [width, height]);

  useEffect(() => { redraw(); }, [redraw, version]);

  const composite = useCallback(() => {
    const image = imageRef.current;
    const all = strokes.current;
    if (!image || all.length === 0) return;
    const naturalW = image.naturalWidth, naturalH = image.naturalHeight;
    if (!naturalW || !naturalH) return;
    const canvas = document.createElement("canvas");
    canvas.width = naturalW;
    canvas.height = naturalH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(image, 0, 0, naturalW, naturalH);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255, 214, 0, 0.45)";
    ctx.lineWidth = Math.max(4, naturalH * 0.04);
    for (const stroke of all) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x * naturalW, stroke[0].y * naturalH);
      for (let i = 1; i < stroke.length; i += 1) ctx.lineTo(stroke[i].x * naturalW, stroke[i].y * naturalH);
      if (stroke.length === 1) ctx.lineTo(stroke[0].x * naturalW + 1, stroke[0].y * naturalH);
      ctx.stroke();
    }
    const png = canvas.toDataURL("image/png").split(",")[1];
    if (png) void replacePinImage(label, png).catch((error) => onError(String(error)));
  }, [imageRef, label, onError]);

  const normalize = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  return (
    <canvas ref={canvasRef} className={`pin-highlight-layer${active ? " pin-highlight-layer--active" : ""}`}
      onPointerDown={(event) => {
        if (!active || event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        painting.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        current.current = [normalize(event)];
        setVersion((value) => value + 1);
      }}
      onPointerMove={(event) => {
        if (!painting.current || !current.current) return;
        event.stopPropagation();
        current.current.push(normalize(event));
        redraw();
      }}
      onPointerUp={(event) => {
        if (!painting.current) return;
        event.stopPropagation();
        painting.current = false;
        const points = current.current ?? [];
        current.current = null;
        if (points.length > 0) {
          strokes.current.push(points);
          setVersion((value) => value + 1);
          composite();
        }
      }}
      onPointerCancel={() => { painting.current = false; current.current = null; setVersion((value) => value + 1); }}
    />
  );
}
