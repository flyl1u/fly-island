import { type CSSProperties, type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { holdNativePicker } from "../../lib/nativePickerHold";
import { useTranslation } from "../../i18n";
import {
  isQuickLinkUploadMime, normalizeQuickLinkColor, normalizeQuickLinkIcon, normalizeQuickLinkName,
  normalizeQuickLinkUploadOffset, normalizeQuickLinkUploadZoom, normalizeQuickLinkUrl,
  QUICK_LINK_PALETTE, QUICK_LINK_TRANSPARENT, QUICK_LINK_UPLOAD_BYTES_MAX, QUICK_LINK_UPLOAD_DIMENSION_MAX,
  QUICK_LINK_UPLOAD_ZOOM_MAX, QUICK_LINK_UPLOAD_ZOOM_MIN, QUICK_LINK_UPLOAD_ZOOM_STEP,
} from "./quickLinks.ts";
import { QuickLinkIcon } from "./QuickLinkIcon.tsx";
import { pickQuickLinkImage } from "./quickLinkImagePicker.ts";
import type { QuickLink, QuickLinkIconSource, QuickLinkLetterMode } from "./types.ts";
import { addQuickLink, updateQuickLink, type QuickLinkSaveResult } from "./useQuickLinks.ts";
import "./QuickLinkEditor.css";
import "./QuickLinkEditorControls.css";

const SOURCES: readonly QuickLinkIconSource[] = ["letter", "upload"];
const LETTER_MODES: readonly QuickLinkLetterMode[] = ["initial", "full"];
const IMAGE_MAX = 192;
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
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        if (width > QUICK_LINK_UPLOAD_DIMENSION_MAX || height > QUICK_LINK_UPLOAD_DIMENSION_MAX) {
          reject(new Error("dimensions"));
          return;
        }
        try {
          const scale = Math.min(1, IMAGE_MAX / Math.max(width, height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("canvas");
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          reject(new Error("canvas"));
        }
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
  const [saveError, setSaveError] = useState<QuickLinkSaveResult | null>(null);
  const [uploadError, setUploadError] = useState<"" | "type" | "size" | "dimensions" | "read">("");
  const [panning, setPanning] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const panRef = useRef<{
    pointerId: number; clientX: number; clientY: number;
    offsetX: number; offsetY: number; maxX: number; maxY: number; scale: number;
  } | null>(null);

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
  /** An uploaded picture gets its crop controls: default 1:1 cover, zoom and drag to reposition. */
  const hasUpload = icon.source === "upload" && Boolean(icon.value);
  const uploadZoom = icon.source === "upload" ? icon.zoom ?? 1 : 1;
  const uploadOffsetX = icon.offsetX ?? 0;
  const uploadOffsetY = icon.offsetY ?? 0;

  const setUploadZoom = (value: number) => {
    setIcon((prev) => prev.source === "upload"
      ? normalizeQuickLinkIcon({ ...prev, zoom: normalizeQuickLinkUploadZoom(value) })
      : prev);
  };
  const resetUploadCrop = () => {
    setIcon((prev) => prev.source === "upload"
      ? normalizeQuickLinkIcon({ ...prev, zoom: 1, offsetX: 0, offsetY: 0 })
      : prev);
  };
  /** The system colour dialog steals the focus and the cursor leaves the island; hold it open
      until the dialog commits or closes so the chosen value still reaches the mounted form. */
  const openColorPicker = () => {
    const input = pickerRef.current;
    if (!input) return;
    const close = holdNativePicker(input);
    try {
      input.click();
    } catch {
      close("cancel");
    }
  };
  const beginPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!hasUpload || (event.pointerType === "mouse" && event.button !== 0)) return;
    const image = event.currentTarget.querySelector<HTMLImageElement>(".quick-link-icon__image");
    const tile = event.currentTarget.querySelector<HTMLElement>(".quick-link-icon");
    if (!image || !tile || !image.naturalWidth || !image.naturalHeight) return;
    const local = tile.offsetWidth || 64;
    const rendered = tile.getBoundingClientRect().width;
    const scale = rendered > 0 ? rendered / local : 1;
    const ratio = image.naturalWidth / image.naturalHeight;
    const zoom = icon.zoom ?? 1;
    const width = (ratio >= 1 ? local * ratio : local) * zoom;
    const height = (ratio > 0 && ratio < 1 ? local / ratio : local) * zoom;
    const maxX = Math.max(0, (width - local) / 2);
    const maxY = Math.max(0, (height - local) / 2);
    if (maxX < 0.5 && maxY < 0.5) return;
    panRef.current = {
      pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      offsetX: uploadOffsetX, offsetY: uploadOffsetY, maxX, maxY, scale,
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    setPanning(true);
  };
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = (event.clientX - drag.clientX) / drag.scale;
    const deltaY = (event.clientY - drag.clientY) / drag.scale;
    const offsetX = drag.maxX > 0 ? normalizeQuickLinkUploadOffset(drag.offsetX + deltaX / drag.maxX) : 0;
    const offsetY = drag.maxY > 0 ? normalizeQuickLinkUploadOffset(drag.offsetY + deltaY / drag.maxY) : 0;
    setIcon((prev) => normalizeQuickLinkIcon({ ...prev, source: "upload", offsetX, offsetY }));
  };
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panRef.current?.pointerId !== event.pointerId) return;
    panRef.current = null;
    setPanning(false);
  };

  const chooseUpload = async () => {
    const file = await pickQuickLinkImage();
    if (!file) return;
    if (!isQuickLinkUploadMime(file.type)) { setUploadError("type"); return; }
    if (file.size > QUICK_LINK_UPLOAD_BYTES_MAX) { setUploadError("size"); return; }
    try {
      const value = await readImage(file);
      setUploadError("");
      setIcon(normalizeQuickLinkIcon({ source: "upload", value }));
    } catch (error) {
      setUploadError(error instanceof Error && error.message === "dimensions" ? "dimensions" : "read");
    }
  };
  const uploadErrorText = uploadError === "size" ? text.uploadTooLarge
    : uploadError === "dimensions" ? text.uploadTooLargeDimensions
    : uploadError ? text.uploadFailed : "";
  const describeSaveError = (issue: QuickLinkSaveResult) => issue === "duplicate-url" ? text.duplicateUrl
    : issue === "full" ? text.full
    : issue === "storage" ? text.saveFailed
    : issue === "invalid-url" ? text.invalidUrl : "";
  const fieldError = invalid ? text.invalidUrl : saveError && saveError !== "ok" ? describeSaveError(saveError) : "";

  const save = () => {
    const target = normalizeQuickLinkUrl(url);
    setInvalid(!target);
    setSaveError(null);
    if (!target) return;
    const next: QuickLink = {
      ...link, name: normalizeQuickLinkName(name, target), url: target,
      icon: normalizeQuickLinkIcon(icon), color: chosen || undefined,
    };
    const result = isNew ? addQuickLink(next) : updateQuickLink(next);
    if (result !== "ok") { setSaveError(result); return; }
    onDone();
  };

  return (
    <div className="quick-links-editor">
      <aside className="quick-links-editor__preview" aria-hidden="true"
        style={previewTint ? ({ "--ql-editor-tint": previewTint } as CSSProperties) : undefined}>
        <span className="quick-links-editor__label">{text.preview}</span>
        <div
          className={`quick-links-editor__stage${hasUpload ? " quick-links-editor__stage--pannable" : ""}${panning ? " quick-links-editor__stage--panning" : ""}`}
          onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}>
          <QuickLinkIcon link={{ ...link, name, icon, color: chosen || undefined }} size={64} />
        </div>
        <span className="quick-links-editor__preview-name">{name || "—"}</span>
      </aside>

      <div className="quick-links-editor__fields">
        <label className="quick-links-editor__field">
          <span>{text.url}</span>
          <input value={url} maxLength={2048} autoFocus={isNew}
            onChange={(event) => {
              setUrl(event.target.value);
              if (invalid) setInvalid(false);
              if (saveError) setSaveError(null);
            }}
            spellCheck={false} aria-invalid={invalid} placeholder={text.urlPlaceholder} />
        </label>
        <label className="quick-links-editor__field">
          <span>{text.name}</span>
          <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
        </label>
        {fieldError && <p className="quick-links-editor__error" role="alert">{fieldError}</p>}
      </div>

      <div className="quick-links-editor__visual">
        <div className="quick-links-editor__sources">
          {SOURCES.map((source) => (
            <button key={source} type="button"
              className={`quick-links-editor__source${icon.source === source ? " quick-links-editor__source--active" : ""}`}
              aria-pressed={icon.source === source}
              title={source === "letter" ? text.letterIcon : undefined}
              onClick={() => {
                if (source === "upload") { void chooseUpload(); return; }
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
        {uploadErrorText && <p className="quick-links-editor__error" role="alert">{uploadErrorText}</p>}

        {hasUpload && (
          <div className="quick-links-editor__upload-tools">
            <div className="quick-links-editor__zoom-row">
              <span className="quick-links-editor__zoom-label">{text.zoom}</span>
              <input type="range" className="quick-links-editor__zoom"
                min={QUICK_LINK_UPLOAD_ZOOM_MIN} max={QUICK_LINK_UPLOAD_ZOOM_MAX} step={QUICK_LINK_UPLOAD_ZOOM_STEP}
                value={uploadZoom} aria-label={text.zoom}
                style={{ "--quick-zoom-fill": `${((uploadZoom - QUICK_LINK_UPLOAD_ZOOM_MIN) / (QUICK_LINK_UPLOAD_ZOOM_MAX - QUICK_LINK_UPLOAD_ZOOM_MIN)) * 100}%` } as CSSProperties}
                onChange={(event) => setUploadZoom(Number(event.target.value))} />
              <output className="quick-links-editor__zoom-value">{Math.round(uploadZoom * 100)}%</output>
              <button type="button" className="quick-links-editor__zoom-reset"
                title={text.zoomReset} disabled={uploadZoom === 1 && uploadOffsetX === 0 && uploadOffsetY === 0}
                onClick={resetUploadCrop}>{text.zoomReset}</button>
            </div>
            <span className="quick-links-editor__zoom-hint">{text.zoomHint}</span>
          </div>
        )}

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
      </div>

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
              onClick={openColorPicker} />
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

      <div className="quick-links-editor__actions">
        <button type="button" className="quick-links-editor__cancel" onClick={onDone}>{text.cancel}</button>
        <button type="button" className="quick-links-editor__save" onClick={save}>{text.save}</button>
      </div>
    </div>
  );
}
