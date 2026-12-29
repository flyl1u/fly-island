import { useEffect } from "react";
import { Trash2, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/** Recycle Bin or gone for good. */
export type DeleteMode = "trash" | "forever";

type Props = {
  names: string[];
  mode: DeleteMode;
  canPurge: boolean;
  /** Why the previous attempt did not go through; the dialog stays open to show it. */
  note?: string | null;
  onMode: (mode: DeleteMode) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Asks before deleting. Delete opens it on the Recycle Bin, Shift+Delete on the
 * permanent variant; the other option stays one click away either way.
 */
export function DeleteConfirmDialog({ names, mode, canPurge, note = null, onMode, onConfirm, onCancel }: Props) {
  const t = useTranslation().externalStorage;
  const forever = mode === "forever";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Capture phase plus stopImmediatePropagation keeps the island's own
      // Escape handler from collapsing the window at the same time.
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return (
    <div className="ext-storage-conflict" role="dialog" aria-modal="true" aria-label={t.deleteTitle}>
      <div className="ext-storage-conflict__card">
        <header className="ext-storage-conflict__head">
          <span className="ext-storage-conflict__badge">
            {forever ? <TriangleAlert size={12} {...ICON} /> : <Trash2 size={12} {...ICON} />}
          </span>
          <strong>{forever ? t.deleteForeverTitle : t.deleteTitle}</strong>
          <span className="ext-storage-conflict__step">{t.deleteCount(names.length)}</span>
          <button type="button" className="ext-storage-icon-button" aria-label={t.deleteCancel}
            title={t.deleteCancel} onClick={onCancel}>
            <X size={12} {...ICON} />
          </button>
        </header>

        <ul className="ext-storage-names">
          {names.slice(0, 4).map((name) => (
            <li key={name} className="ext-storage-names__item" title={name}>{name}</li>
          ))}
          {names.length > 4 && (
            <li className="ext-storage-names__item ext-storage-names__more">
              {t.deleteMore(names.length - 4)}
            </li>
          )}
        </ul>

        <p className="ext-storage-conflict__hint">
          {forever ? t.deleteForeverHint : t.deleteTrashHint}
        </p>

        {note && <p className="ext-storage-conflict__note">{note}</p>}

        <div className="ext-storage-conflict__options">
          <button type="button"
            className={`ext-storage-conflict__option${
              forever ? " ext-storage-conflict__option--danger" : " ext-storage-conflict__option--primary"}`}
            disabled={forever && !canPurge} onClick={onConfirm}>
            <span className="ext-storage-conflict__option-icon"><Trash2 size={12} {...ICON} /></span>
            <span className="ext-storage-conflict__label">
              <strong>{forever ? t.deleteForever : t.deleteToTrash}</strong>
              <span>{forever ? t.deleteForeverHintShort : t.deleteTrashHintShort}</span>
            </span>
          </button>
          <button type="button" className="ext-storage-conflict__option"
            disabled={!forever && !canPurge} onClick={() => onMode(forever ? "trash" : "forever")}>
            <span className="ext-storage-conflict__option-icon">
              {forever ? <Trash2 size={12} {...ICON} /> : <TriangleAlert size={12} {...ICON} />}
            </span>
            <span className="ext-storage-conflict__label">
              <strong>{forever ? t.deleteSwitchTrash : t.deleteSwitchForever}</strong>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
