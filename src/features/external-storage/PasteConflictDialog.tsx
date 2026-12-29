import { useEffect, useState } from "react";
import { Copy, File as FileIcon, Folder, RefreshCw, X } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { answerPasteConflict, cancelPaste } from "./store";
import type { PasteConflictQueue } from "./state";
import { formatExternalSize, type ConflictAction } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/**
 * Asks what to do about one same-named item. Covers the panel instead of adding
 * rows, so the island height never changes while it is open.
 */
export function PasteConflictDialog({ queue }: { queue: PasteConflictQueue }) {
  const t = useTranslation().externalStorage;
  const { locale } = useLocale();
  const [applyAll, setApplyAll] = useState(false);
  const entry = queue.entries[queue.index];
  const remaining = queue.entries.length - queue.index - 1;

  // A new paste restarts the "apply to all" choice.
  useEffect(() => { setApplyAll(false); }, [queue.token]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Capture phase plus stopImmediatePropagation keeps the island's own
      // Escape handler from collapsing the window at the same time.
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelPaste();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  if (!entry) return null;

  const answer = (action: ConflictAction) => { void answerPasteConflict(action, applyAll); };
  const meta = entry.isDir
    ? t.folder
    : `${formatExternalSize(entry.size, locale)} · ${t.conflictOnDevice(formatExternalSize(entry.targetSize, locale))}`;

  return (
    <div className="ext-storage-conflict" role="dialog" aria-modal="true" aria-label={t.conflictTitle}>
      <div className="ext-storage-conflict__card">
        <header className="ext-storage-conflict__head">
          <span className="ext-storage-conflict__badge"><Copy size={12} {...ICON} /></span>
          <strong>{t.conflictTitle}</strong>
          <span className="ext-storage-conflict__step">
            {t.conflictStep(queue.index + 1, queue.entries.length)}
          </span>
          <button type="button" className="ext-storage-icon-button" aria-label={t.conflictCancel}
            title={t.conflictCancel} onClick={cancelPaste}>
            <X size={12} {...ICON} />
          </button>
        </header>

        <div className="ext-storage-conflict__file">
          <span className="ext-storage-conflict__file-icon">
            {entry.isDir ? <Folder size={13} {...ICON} /> : <FileIcon size={13} {...ICON} />}
          </span>
          <span className="ext-storage-conflict__name" title={entry.name}>{entry.name}</span>
          <span className="ext-storage-conflict__meta">{meta}</span>
        </div>

        <p className="ext-storage-conflict__hint">{t.conflictHint}</p>

        <div className="ext-storage-conflict__options">
          <button type="button" className="ext-storage-conflict__option ext-storage-conflict__option--danger"
            disabled={!entry.canReplace} onClick={() => answer("replace")}>
            <span className="ext-storage-conflict__option-icon"><RefreshCw size={12} {...ICON} /></span>
            <span className="ext-storage-conflict__label">
              <strong>{t.conflictReplace}</strong>
              <span>{t.conflictReplaceHint}</span>
            </span>
          </button>
          <button type="button" className="ext-storage-conflict__option" onClick={() => answer("skip")}>
            <span className="ext-storage-conflict__option-icon"><X size={12} {...ICON} /></span>
            <span className="ext-storage-conflict__label">
              <strong>{t.conflictSkip}</strong>
              <span>{t.conflictSkipHint}</span>
            </span>
          </button>
          <button type="button" className="ext-storage-conflict__option ext-storage-conflict__option--primary"
            onClick={() => answer("copy")}>
            <span className="ext-storage-conflict__option-icon"><Copy size={12} {...ICON} /></span>
            <span className="ext-storage-conflict__label">
              <strong>{t.conflictCopy}</strong>
              <span className="ext-storage-conflict__copy-name">{t.conflictCopyHint(entry.copyName)}</span>
            </span>
          </button>
        </div>

        {remaining > 0 && (
          <label className="ext-storage-conflict__all">
            <input type="checkbox" checked={applyAll}
              onChange={(event) => setApplyAll(event.target.checked)} />
            <span>{t.conflictApplyAll(remaining)}</span>
          </label>
        )}
      </div>
    </div>
  );
}
