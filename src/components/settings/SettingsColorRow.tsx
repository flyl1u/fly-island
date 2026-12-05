import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useTranslation } from "../../i18n";
import { SettingsColor } from "./SettingsColor";
import { SettingsRow } from "./SettingsRow";

function normalizeHexDraft(input: string, fallback: string): string {
  const digits = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(digits)) return `#${digits.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(digits)) {
    return `#${digits.split("").map((ch) => ch + ch).join("").toUpperCase()}`;
  }
  return fallback;
}

/**
 * A settings row for an optional hex color: shows a reset link when customized, an editable
 * hex code, and the in-page HSV picker with copy and screen eyedropper tools.
 */
export function SettingsColorRow({
  title,
  description,
  indent,
  value,
  fallback,
  onChange,
}: {
  title: string;
  description?: string;
  indent?: boolean;
  /** Saved `#RRGGBB`, or `""` when using the theme default. */
  value: string;
  /** Visual swatch color shown when `value` is `""`. */
  fallback: string;
  onChange: (next: string) => void;
}) {
  const t = useTranslation();
  const [editing, setEditing] = useState<{ draft: string; original: string } | null>(null);
  const shown = (value || fallback).toUpperCase();

  const save = () => {
    if (!editing) return;
    const next = normalizeHexDraft(editing.draft, editing.original);
    setEditing(null);
    if (next !== editing.original) onChange(next);
  };

  const hexControl = editing ? (
    <input
      className="settings-color__hex-input"
      type="text"
      aria-label={title}
      value={editing.draft}
      autoFocus
      autoComplete="off"
      spellCheck={false}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setEditing({ ...editing, draft: event.currentTarget.value })}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          save();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setEditing(null);
        }
      }}
    />
  ) : (
    <button
      className="settings-color__hex-button"
      type="button"
      aria-label={title}
      onClick={() => setEditing({ draft: shown, original: shown })}
    >
      {shown}
    </button>
  );

  return (
    <SettingsRow
      indent={indent}
      title={title}
      description={description}
      control={
        <div className="settings-color-row">
          {value && (
            <button
              className="settings-color__tool"
              type="button"
              aria-label={`${t.settings.layout.resetToDefault} · ${title}`}
              title={t.settings.layout.resetToDefault}
              onClick={() => onChange("")}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
          <SettingsColor
            value={shown}
            ariaLabel={title}
            onChange={onChange}
            valueControl={hexControl}
          />
        </div>
      }
    />
  );
}
