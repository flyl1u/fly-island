import { useEffect, useRef, useState } from "react";
import { copyScreenshotText, decodeScreenshotBarcodes, type ScreenRect } from "../../features/screenshot/api";
import { barcodeMarks, type OverlayCodeMark } from "../../features/screenshot/barcodeMarks";
import { useTranslation } from "../../i18n";

/** Blue dots over detected QR/barcodes after a selection is confirmed; clicking opens a copy-only card. */
export function ScreenshotCodeMarks({ rect, scale, scaleY, cropPng, recropKey }: {
  rect: ScreenRect | null;
  scale: number;
  scaleY: number;
  cropPng: () => string | null;
  recropKey?: string | number;
}) {
  const { screenshot: t } = useTranslation();
  const [marks, setMarks] = useState<OverlayCodeMark[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  const rectKey = rect ? `${rect.x},${rect.y},${rect.width},${rect.height}` : "";
  useEffect(() => {
    setActive(null);
    setMarks([]);
    if (!rect) return;
    let alive = true;
    const wait = window.setTimeout(() => {
      const png = cropPng();
      if (!png) return;
      void decodeScreenshotBarcodes(png)
        .then((hits) => { if (alive) setMarks(barcodeMarks(hits, scale, scaleY, rect)); })
        .catch(() => { if (alive) setMarks([]); });
    }, 220);
    return () => { alive = false; window.clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rectKey, scale, scaleY, recropKey]);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  if (!rect || marks.length === 0) return null;
  const activeMark = active !== null ? marks[active] : null;
  return (
    <>
      {marks.map((mark, index) => (
        <button key={`${index}-${mark.x.toFixed(0)}-${mark.y.toFixed(0)}`} type="button"
          className="screenshot-code-dot" aria-label={t.barcodeResult}
          style={{ left: mark.x - 10, top: mark.y - 10 }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => { event.stopPropagation(); setActive(active === index ? null : index); }} />
      ))}
      {activeMark ? (
        <div className="screenshot-code-card" role="dialog" aria-label={t.barcodeResult}
          style={{ left: Math.max(8, Math.min(activeMark.x + 16, window.innerWidth - 300)), top: Math.max(8, Math.min(activeMark.y + 16, window.innerHeight - 150)) }}
          onPointerDown={(event) => event.stopPropagation()}>
          <div className="screenshot-code-card-head">
            <span>{activeMark.format}</span>
            <button type="button" className="screenshot-code-close" aria-label={t.close} onClick={() => setActive(null)}>×</button>
          </div>
          <textarea readOnly className="screenshot-code-text" value={activeMark.text} rows={3} />
          <button type="button" className="screenshot-code-copy" onClick={() => {
            void copyScreenshotText(activeMark.text).then(() => {
              setCopied(active);
              if (timer.current !== null) window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => setCopied(null), 1600);
            }).catch(() => {});
          }}>{copied === active ? t.copied : t.barcodeCopy}</button>
        </div>
      ) : null}
    </>
  );
}
