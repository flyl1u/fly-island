import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fitDisplaySize } from "../../features/screenshot/imageQuality";

export function ScreenshotResizePreview({ png, children, width, height, original, label, onWheel }: {
  png?: string; children?: ReactNode; width: number; height: number; original: { width: number; height: number }; label: string;
  onWheel: (deltaY: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [space, setSpace] = useState({ width: 1, height: 1 });
  const wheel = useRef(onWheel); wheel.current = onWheel;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSpace({ width: Math.max(1, element.clientWidth - 48), height: Math.max(1, element.clientHeight - 48) });
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    const resize = (event: WheelEvent) => { if (!event.deltaY) return; event.preventDefault(); wheel.current(event.deltaY); };
    element.addEventListener("wheel", resize, { passive: false });
    return () => { observer.disconnect(); element.removeEventListener("wheel", resize); };
  }, []);
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  if (children) {
    const fit = Math.min(1, space.width / original.width || 1);
    return <div className="screenshot-save-preview" ref={ref} title={label}>
      <div className="screenshot-save-preview-content" style={{ width: Math.max(1, width * fit), height: Math.max(1, height * fit) }}>{children}</div>
    </div>;
  }
  const base = fitDisplaySize(original.width || 1, original.height || 1, space.width, space.height, dpr);
  const ratioW = original.width ? width / original.width : 1;
  const ratioH = original.height ? height / original.height : 1;
  const displayPhysW = Math.max(1, Math.round(base.physicalWidth * ratioW));
  const displayPhysH = Math.max(1, Math.round(base.physicalHeight * ratioH));
  const crisp = displayPhysW === original.width && displayPhysH === original.height;
  return <div className="screenshot-save-preview" ref={ref} title={label}>
    <img
      src={`data:image/png;base64,${png}`}
      alt={label}
      style={{
        width: displayPhysW / dpr,
        height: displayPhysH / dpr,
        imageRendering: crisp ? "pixelated" : undefined,
      }}
    />
  </div>;
}
