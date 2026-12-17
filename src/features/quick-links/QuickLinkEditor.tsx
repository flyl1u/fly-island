import { type CSSProperties, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import {
  normalizeQuickLinkColor, normalizeQuickLinkIcon, normalizeQuickLinkName, normalizeQuickLinkUrl,
  QUICK_LINK_PALETTE, QUICK_LINK_TRANSPARENT,
} from "./quickLinks.ts";
import { QuickLinkIcon } from "./QuickLinkIcon.tsx";
import type { QuickLink, QuickLinkIconSource, QuickLinkLetterMode } from "./types.ts";
import { addQuickLink, updateQuickLink } from "./useQuickLinks.ts";
import "./QuickLinkEditor.css";
import "./QuickLinkEditorControls.css";

const SOURCES: readonly QuickLinkIconSource[] = ["letter", "upload"];
const LETTER_MODES: readonly QuickLinkLetterMode[] = ["initial", "full"];
const IMAGE_MAX = 96;
const DEFAULT_COLOR = "#5fa8e8";

/** Compress a picked image to a small PNG data URL so it fits in localStorage. */
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("decode"));
      image.onload = () => {
        const scale = Math.min(1, IMAGE_MAX / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("canvas"));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      image.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}

/** The expanded form for one link: address, name, icon source and background colour. */
export function QuickLinkEditor({ link, isNew = false, onDone }: {
  link: QuickLink;
  /** True for a draft opened from the island's add tile: saving inserts it instead of updating. */
  isNew?: boolean;
  onDone: () => void;
}) {
  const text = useTranslation().quickLinks.settings;
  const [url, setUrl] = useState(link.url);
  const [name, setName] = useState(link.name);
  // Legacy site/glyph icons read as letter tiles; only letter and upload are offered.
  const [icon, setIcon] = useState(() => normalizeQuickLinkIcon(link.icon));
  const [color, setColor] = useState(link.color ?? "");
  const [invalid, setInvalid] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  const chosen = normalizeQuickLinkColor(color);
  const isClear = chosen === QUICK_LINK_TRANSPARENT;
  const isCustom = Boolean(chosen) && !isClear && !QUICK_LINK_PALETTE.includes(chosen as typeof QUICK_LINK_PALETTE[number]);
  const letterMode: QuickLinkLetterMode = icon.source === "letter" && icon.value === "full" ? "full" : "initial";
  /** Each source option previews what choosing it would produce, letter mode included. */
  const iconFor = (source: QuickLinkIconSource): QuickLink["icon"] => {
    if (source === "letter") return normalizeQuickLinkIcon({ source, value: letterMode });
    return { source };
  };
  const previewTint = chosen && !isClear ? chosen : undefined;

  const pickImage = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) { setUploadError(true); return; }
    void readImage(file).then((value) => {
      setUploadError(false);
      setIcon(normalizeQuickLinkIcon({ source: "upload", value }));
    }).catch(() => setUploadError(true));
  };

  const save = () => {
    const target = normalizeQuickLinkUrl(url);
    setInvalid(!target);
    if (!target) return;
    const next: QuickLink = {
      ...link, name: normalizeQuickLinkName(name, target), url: target,
      icon: normalizeQuickLinkIcon(icon), color: chosen || undefined,
    };
    if (isNew) addQuickLink(next);
    else updateQuickLink(next);
    onDone();
  };

  return (
    <div className="quick-links-editor">
      <aside className="quick-links-editor__preview" aria-hidden="true"
        style={previewTint ? ({ "--ql-editor-tint": previewTint } as CSSProperties) : undefined}>
        <span className="quick-links-editor__label">{text.preview}</span>
        <div className="quick-links-editor__stage">
          <QuickLinkIcon link={{ ...link, name, icon, color: chosen || undefined }} size={64} />
        </div>
        <span className="quick-links-editor__preview-name">{name || "—"}</span>
      </aside>

      <div className="quick-links-editor__fields">
        <label className="quick-links-editor__field">
          <span>{text.url}</span>
          <input value={url} maxLength={2048} autoFocus={isNew}
            onChange={(event) => setUrl(event.target.value)}
            spellCheck={false} aria-invalid={invalid} placeholder={text.urlPlaceholder} />
        </label>
        <label className="quick-links-editor__field">
          <span>{text.name}</span>
          <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
        </label>
        {invalid && <p className="quick-links-editor__error" role="alert">{text.invalidUrl}</p>}
      </div>

      <div className="quick-links-editor__visual">
        <div className="quick-links-editor__sources">
          {SOURCES.map((source) => (
            <button key={source} type="button"
              className={`quick-links-editor__source${icon.source === source ? " quick-links-editor__source--active" : ""}`}
              aria-pressed={icon.source === source}
              title={source === "letter" ? text.letterIcon : undefined}
              onClick={() => {
                if (source === "upload") { fileRef.current?.click(); return; }
                // Clicking "letter" again flips between the initial and the whole name.
                if (icon.source === "letter") {
                  setIcon(normalizeQuickLinkIcon({ source, value: letterMode === "full" ? "initial" : "full" }));
                  return;
                }
                setIcon(normalizeQuickLinkIcon({ source }));
              }}>
              <QuickLinkIcon link={{ ...link, name, icon: iconFor(source), color: chosen || undefined }} size={32} />
              <span>{text.iconSources[source]}</span>
            </button>
          ))}
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden aria-hidden="true"
          onChange={(event) => { pickImage(event.target.files?.[0]); event.target.value = ""; }} />
        {uploadError && <p className="quick-links-editor__error" role="alert">{text.uploadFailed}</p>}

        {icon.source === "letter" && (
          <div className="quick-links-editor__letter-modes" role="group" aria-label={text.letterIcon}>
            {LETTER_MODES.map((mode) => (
              <button key={mode} type="button"
                className={`quick-links-editor__letter-mode${letterMode === mode ? " quick-links-editor__letter-mode--active" : ""}`}
                aria-pressed={letterMode === mode}
                onClick={() => setIcon(normalizeQuickLinkIcon({ source: "letter", value: mode }))}>
                {text.letterModes[mode]}
              </button>
            ))}
          </div>
        )}

        <div className="quick-links-editor__colors">
          <span className="quick-links-editor__label">{text.backgroundColor}</span>
          <div className="quick-links-editor__colors-row">
            <div className="quick-links-editor__palette" role="group" aria-label={text.backgroundColor}>
              <button type="button" title={text.transparentColor}
                className="quick-links-editor__swatch quick-links-editor__swatch--clear"
                aria-label={text.transparentColor} aria-pressed={isClear}
                onClick={() => setColor(QUICK_LINK_TRANSPARENT)} />
              {QUICK_LINK_PALETTE.map((swatch) => (
                <button key={swatch} type="button" className="quick-links-editor__swatch"
                  style={{ background: swatch }} aria-label={swatch}
                  aria-pressed={chosen === swatch}
                  onClick={() => setColor(swatch)} />
              ))}
              <button type="button" title={text.customColor}
                className="quick-links-editor__swatch quick-links-editor__swatch--custom"
                aria-label={text.customColor} aria-pressed={isCustom}
                onClick={() => pickerRef.current?.click()} />
              <input ref={pickerRef} type="color" className="quick-links-editor__picker"
                aria-label={text.colorPicker} tabIndex={-1}
                value={chosen && !isClear ? chosen : DEFAULT_COLOR}
                onChange={(event) => setColor(event.target.value)} />
            </div>
            <input className="quick-links-editor__hex" value={isClear ? "" : color} maxLength={7} spellCheck={false}
              aria-label={text.hexColor} placeholder={DEFAULT_COLOR}
              onChange={(event) => setColor(event.target.value)} />
          </div>
        </div>
      </div>

      <div className="quick-links-editor__actions">
        <button type="button" className="quick-links-editor__cancel" onClick={onDone}>{text.cancel}</button>
        <button type="button" className="quick-links-editor__save" onClick={save}>{text.save}</button>
      </div>
    </div>
  );
}
