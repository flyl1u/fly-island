import { useCallback, useEffect, useState } from "react";
import { pinOcrLines, pinOcrRich } from "../../features/screenshot/api";

export type PinCharLine = { chars: string[]; xs: number[]; x: number; y: number; width: number; height: number };

/** Loads OCR lines for a pinned image as per-character entries with horizontal centers. */
export function usePinText(label: string, active: boolean) {
  const [lines, setLines] = useState<PinCharLine[]>([]);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    void pinOcrRich(label)
      .then((rich) => (rich.length ? rich : pinOcrLines(label).then((rows) => rows.map((row) => ({ ...row, charXs: [] as number[] })))))
      .then((rows) => {
        if (!alive) return;
        setLines(rows.map((row) => {
          const chars = Array.from(row.text);
          const n = chars.length || 1;
          const xs = row.charXs && row.charXs.length === chars.length
            ? row.charXs
            : chars.map((_, i) => row.x + (row.width * (i + 0.5)) / n);
          return { chars, xs, x: row.x, y: row.y, width: row.width, height: row.height };
        }));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [label, active]);
  const replaceChar = useCallback((lineIndex: number, charIndex: number, value: string) => {
    setLines((current) => current.map((line, li) => li === lineIndex
      ? { ...line, chars: line.chars.map((ch, ci) => (ci === charIndex ? value : ch)) }
      : line));
  }, []);
  const plainText = useCallback(() => lines.map((line) => line.chars.join("")).join("\n"), [lines]);
  return { lines, replaceChar, plainText };
}
