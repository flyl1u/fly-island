import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { copyScreenshotText, destroyPinnedImage, pinnedImageSrc, pinOcrLines, revealPinnedImage } from "../../features/screenshot/api";
import { documentLines, documentPlainText, naturalTextLines, type OcrDocumentLine } from "../../features/screenshot/ocrDocument";

export function useOcrDocument() {
  const label = getCurrentWindow().label;
  const [src, setSrc] = useState("");
  const [rows, setRows] = useState<OcrDocumentLine[]>([]);
  const [natural, setNatural] = useState({ width: 1, height: 1 });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const job = useRef<Promise<OcrDocumentLine[]> | null>(null);
  const revealed = useRef(false);
  const copiedTimer = useRef<number | null>(null);

  const reveal = useCallback(() => {
    if (revealed.current) return;
    revealed.current = true;
    void revealPinnedImage(label).catch((cause) => setError(String(cause)));
  }, [label]);

  useEffect(() => {
    let alive = true;
    void pinnedImageSrc(label).then((path) => { if (alive) setSrc(convertFileSrc(path)); })
      .catch((cause) => { if (alive) setError(String(cause)); });
    job.current ??= pinOcrLines(label).then(naturalTextLines);
    void job.current.then((lines) => { if (alive) setRows(lines); })
      .catch((cause) => { if (alive) setError(String(cause)); })
      .finally(() => { if (alive) setBusy(false); });
    const timer = window.setTimeout(() => {
      if (!revealed.current) { revealed.current = true; void revealPinnedImage(label).catch(() => {}); }
    }, 1500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    };
  }, [label]);

  const lines = useMemo(
    () => documentLines(rows, natural.width, natural.height),
    [rows, natural.width, natural.height],
  );

  const copy = useCallback(async (text?: string) => {
    const content = text ?? documentPlainText(lines);
    if (!content) return;
    try {
      await copyScreenshotText(content);
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch (cause) {
      setError(String(cause));
    }
  }, [lines]);

  const close = useCallback(() => {
    void destroyPinnedImage(label).catch((cause) => setError(String(cause)));
  }, [label]);

  return { src, rows, lines, natural, setNatural, busy, error, copied, copy, close, reveal, setError };
}
