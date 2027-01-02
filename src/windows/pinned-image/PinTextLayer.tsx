import { useEffect, useState } from "react";
import { confusablesFor } from "../../features/screenshot/confusables";
import type { PinCharLine } from "./usePinText";

type Menu = { x: number; y: number; line: number; index: number; options: string[] };

/** Transparent per-character OCR text layer: text is selectable, dotted characters offer look-alike fixes. */
export function PinTextLayer({ lines, natural, visible, onReplace }: {
  lines: PinCharLine[];
  natural: { width: number; height: number };
  visible: boolean;
  onReplace: (line: number, index: number, value: string) => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);
  if (natural.width <= 0 || natural.height <= 0) return null;
  return (
    <>
      <div className="pin-text-layer" style={{ display: visible ? undefined : "none" }}>
        {lines.map((line, li) => {
          const lineHeight = Math.max(1, line.height);
          const fontSize = `clamp(9px, ${(lineHeight / natural.height) * 100 * 0.95}cqh, 40px)`;
          return (
            <span key={li} className="pin-text-line" style={{ left: 0, top: `${(line.y / natural.height) * 100}%`, width: "100%", height: `${(line.height / natural.height) * 100}%` }}>
              {line.chars.map((ch, ci) => {
                const total = Math.max(1, line.chars.length);
                const center = line.xs[ci] ?? line.x + (line.width * (ci + 0.5)) / total;
                const prev = ci > 0 ? (line.xs[ci - 1] ?? center - line.width / total) : line.x;
                const next = ci < total - 1 ? (line.xs[ci + 1] ?? center + line.width / total) : line.x + line.width;
                const width = Math.max(1, Math.max(center - prev, next - center));
                const left = center - width / 2;
                const options = confusablesFor(ch);
                return (
                  <span key={`${ci}-${ch}`} className={`pin-text-char${options.length ? " pin-text-char--confusable" : ""}`}
                    style={{ left: `${(left / natural.width) * 100}%`, width: `${(width / natural.width) * 100}%`, fontSize }}
                    onContextMenu={(event) => {
                      if (!options.length) return;
                      event.preventDefault();
                      event.stopPropagation();
                      setMenu({ x: event.clientX, y: event.clientY, line: li, index: ci, options });
                    }}>
                    {ch === " " ? "\u00a0" : ch}
                  </span>
                );
              })}
            </span>
          );
        })}
      </div>
      {menu ? (
        <div className="pin-char-menu" role="menu" style={{ left: Math.max(2, menu.x), top: Math.max(2, menu.y) }}
          onPointerDown={(event) => event.stopPropagation()}>
          {menu.options.map((option) => (
            <button key={option} type="button" role="menuitem" onClick={() => {
              onReplace(menu.line, menu.index, option);
              setMenu(null);
            }}>{option}</button>
          ))}
        </div>
      ) : null}
    </>
  );
}
