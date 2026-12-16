import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pipette } from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  normalizeQuickLinkColor, normalizeQuickLinkIcon, normalizeQuickLinkUrl, QUICK_LINK_PALETTE,
  QUICK_LINK_TRANSPARENT,
} from "./quickLinks.ts";
import { hostnameOf, localDomainFor } from "./logoLookup.ts";
import { packedSiteIcon } from "./siteIconAssets.ts";
import { brandIconFor, forgetSiteIcons, watchSiteIcons } from "./siteIcons.ts";
import { QuickLinkIcon } from "./QuickLinkIcon.tsx";
import type { QuickLink, QuickLinkIconSource, QuickLinkLetterMode } from "./types.ts";
import { updateQuickLink } from "./useQuickLinks.ts";
import "./QuickLinkEditor.css";
import "./QuickLinkEditorControls.css";

const SOURCES = ["site", "letter", "upload"] as const;
const LETTER_MODES: readonly QuickLinkLetterMode[] = ["initial", "full"];
const IMAGE_MAX = 96;
const DEFAULT_COLOR = "#5fa8e8";

/** Black or white ink, whichever reads on the picked background. */
function inkFor(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return "#ffffff";
  const value = Number.parseInt(match[1], 16);
  const luminance = 0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255);
  return luminance > 165 ? "#181b20" : "#ffffff";
}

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

/** The page a link points at: the typed URL, or the domain its name names ("百度" → baidu.com). */
function pageFor(url: string, name: string): string {
  const typed = normalizeQuickLinkUrl(url);
  if (typed) return typed;
  const domain = localDomainFor(name);
  return domain ? `https://${domain}/` : "";
}

/**
 * The editor's icon chain, best picture first. A bundled mark leads, so a covered site shows sharp
 * before any request is made; the brand mark fills in for the rest until the page is read.
 */
function useIconChain(page: string): string[] {
  const heads = useMemo(() => {
    const pack = packedSiteIcon(hostnameOf(page));
    const brand = brandIconFor(page);
    return [pack, brand].filter((url): url is string => Boolean(url));
  }, [page]);
  const [chain, setChain] = useState<string[]>(heads);
  useEffect(() => {
    setChain(heads);
    let stop: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      stop = watchSiteIcons(page, (icons) => {
        const urls = icons.map((icon) => icon.url);
        if (urls.length > 0) setChain(urls);
      });
    }, 350);
    return () => { window.clearTimeout(timer); stop?.(); };
  }, [page, heads]);
  return chain;
}

/** The expanded form for one link: address, name, icon source and background colour. */
export function QuickLinkEditor({ link, onDone }: { link: QuickLink; onDone: () => void }) {
  const text = useTranslation().quickLinks.settings;
  const [url, setUrl] = useState(link.url);
  const [name, setName] = useState(link.name);
  // Built-in glyphs were retired from the editor: an old glyph link opens on its letter instead.
  const [icon, setIcon] = useState(() => {
    const saved = link.icon ?? { source: "site" as QuickLinkIconSource };
    return saved.source === "glyph" ? { source: "letter" as QuickLinkIconSource } : saved;
  });
  const [color, setColor] = useState(link.color ?? "");
  const [invalid, setInvalid] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  const page = pageFor(url, name);
  const chain = useIconChain(page);
  const best = chain[0];
  const chosen = normalizeQuickLinkColor(color);
  const isClear = chosen === QUICK_LINK_TRANSPARENT;
  const isCustom = Boolean(chosen) && !isClear && !QUICK_LINK_PALETTE.includes(chosen as typeof QUICK_LINK_PALETTE[number]);
  const letterMode: QuickLinkLetterMode = icon.source === "letter" && icon.value === "full" ? "full" : "initial";
  /** Each source option previews what choosing it would produce, letter mode included. */
  const iconFor = (source: QuickLinkIconSource): QuickLink["icon"] => {
    if (source === "site") return best ? { source, value: best } : { source };
    if (source === "letter") return { source, value: letterMode };
    return { source };
  };

  // The preview follows the typed address, so the tile matches what will be saved.
  const preview: QuickLink = useMemo(() => ({
    ...link, name, url: page || link.url,
    icon: best ? { source: "site", value: best } : { source: "site" },
    color: chosen || undefined,
  }), [link, name, page, best, chosen]);
  /** The stage shows what Save will produce, whichever icon source is selected. */
  const previewIcon: QuickLink["icon"] = icon.source === "site" ? iconFor("site") : icon;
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
    // A site icon remembers the high-resolution address found for it, so the tile needs no lookup.
    const saved = icon.source === "site" && best
      ? normalizeQuickLinkIcon({ source: "site", value: best })
      : normalizeQuickLinkIcon(icon);
    updateQuickLink({ ...link, name, url: target, icon: saved, color: chosen || undefined });
    forgetSiteIcons(target);
    onDone();
  };

  return (
    <div className="quick-links-editor">
      <aside className="quick-links-editor__preview" aria-hidden="true"
        style={previewTint ? ({ "--ql-editor-tint": previewTint } as CSSProperties) : undefined}>
        <span className="quick-links-editor__label">{text.preview}</span>
        <div className="quick-links-editor__stage">
          <QuickLinkIcon link={{ ...preview, icon: previewIcon }} size={64} />
        </div>
        <span className="quick-links-editor__preview-name">{name || "—"}</span>
      </aside>

      <div className="quick-links-editor__fields">
        <label className="quick-links-editor__field">
          <span>{text.url}</span>
          <input value={url} maxLength={2048} onChange={(event) => setUrl(event.target.value)}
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
                if (source === "letter" && icon.source === "letter") {
                  setIcon(normalizeQuickLinkIcon({ source, value: letterMode === "full" ? "initial" : "full" }));
                  return;
                }
                setIcon(normalizeQuickLinkIcon({ source }));
              }}>
              <QuickLinkIcon link={{ ...preview, icon: iconFor(source) }} size={32} />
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
                className={`quick-links-editor__swatch quick-links-editor__swatch--custom${isCustom ? " quick-links-editor__swatch--custom-active" : ""}`}
                aria-label={text.customColor} aria-pressed={isCustom}
                style={isCustom ? ({ background: chosen, color: inkFor(chosen) } as CSSProperties) : undefined}
                onClick={() => pickerRef.current?.click()}>
                {isCustom
                  ? <Check size={11} strokeWidth={3} aria-hidden="true" />
                  : <Pipette size={11} strokeWidth={2.2} aria-hidden="true" />}
              </button>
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
