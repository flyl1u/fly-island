import { useEffect, useState } from "react";
import type { ScreenRect } from "../../features/screenshot/api";
import type { Annotation } from "../../features/screenshot/annotations";
import { useTranslation } from "../../i18n";

/** Inline single-line input for the note attached to a numbered badge. */
export function ScreenshotNoteInput({ rect, item, onCommit, onClose }: {
  rect: ScreenRect;
  item: Extract<Annotation, { kind: "number" }>;
  onCommit: (value: string) => void;
  onClose: () => void;
}) {
  const { screenshot: t } = useTranslation();
  const [value, setValue] = useState(item.label ?? "");
  useEffect(() => { setValue(item.label ?? ""); }, [item]);
  const commit = () => { onCommit(value.trim()); onClose(); };
  return (
    <input
      className="screenshot-number-note-input"
      type="text"
      autoFocus
      value={value}
      maxLength={80}
      aria-label={t.numberLabel}
      placeholder={t.numberLabelPlaceholder}
      style={{
        left: rect.x + item.at.x + item.size + 8,
        top: rect.y + item.at.y + item.size / 2 - 14,
      }}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); }
        else if (event.key === "Escape") { event.preventDefault(); onClose(); }
      }}
      onPointerDown={(event) => event.stopPropagation()}
    />
  );
}
