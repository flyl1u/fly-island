import { useEffect, useRef } from "react";
import { ASPECT_PRESETS, type AspectPreset } from "../../features/screenshot/aspectRatio";
import { useTranslation } from "../../i18n";

/**
 * Pre-selection helpers: crosshair lines moved via CSS transforms (compositor-only, never layout
 * or React re-render) and the aspect-ratio / repeat-last pill.
 */
export function ScreenshotSelectionBar({ crosshair, showBar, aspect, onAspect, canRepeat, onRepeat, start }: {
  crosshair: boolean;
  showBar: boolean;
  aspect: AspectPreset;
  onAspect: (preset: AspectPreset) => void;
  canRepeat: boolean;
  onRepeat: () => void;
  start?: { x: number; y: number } | null;
}) {
  const { screenshot: t } = useTranslation();
  const vRef = useRef<HTMLDivElement>(null);
  const hRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!crosshair) return;
    const place = (x: number, y: number) => {
      if (vRef.current) vRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
      if (hRef.current) hRef.current.style.transform = `translate3d(0, ${y}px, 0)`;
    };
    place(start?.x ?? innerWidth / 2, start?.y ?? innerHeight / 2);
    const move = (event: PointerEvent) => place(event.clientX, event.clientY);
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [crosshair, start?.x, start?.y]);

  return <>
    {crosshair ? (
      <div className="screenshot-crosshair" aria-hidden="true" data-testid="screenshot-crosshair">
        <div ref={vRef} className="screenshot-crosshair-line" data-crosshair="v" />
        <div ref={hRef} className="screenshot-crosshair-line" data-crosshair="h" />
      </div>
    ) : null}
    {showBar ? (
      <div className="screenshot-preset-bar" role="group" aria-label={t.ratioFree}>
        {ASPECT_PRESETS.map((preset) => (
          <button key={preset} type="button" className={`screenshot-preset${aspect === preset ? " screenshot-preset--active" : ""}`}
            aria-pressed={aspect === preset} onClick={() => onAspect(preset)}>
            {preset === "free" ? t.ratioFree : preset}
          </button>
        ))}
        {canRepeat ? <button type="button" className="screenshot-preset screenshot-preset-repeat" onClick={onRepeat}>{t.repeatLast}</button> : null}
      </div>
    ) : null}
  </>;
}
