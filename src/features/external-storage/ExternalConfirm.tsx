import { useEffect, useState } from "react";
import { ShieldAlert, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { deviceTitle, type ExternalDevice, type ExternalDeviceKind } from "./types";
import { ejectDevice } from "./store";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

type Props = {
  title: string;
  hint: string;
  action: string;
  cancel: string;
  /** Draws the warning badge and the danger button. */
  danger?: boolean;
  /** Extra line above the buttons, e.g. why the last attempt failed. */
  note?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * A yes/no question inside the island.
 *
 * `window.confirm` is a browser dialog: it leaves the island's own visual language,
 * steals focus from the webview and, on this window, cannot be dismissed with the
 * keys the rest of the page listens for. This behaves like the conflict dialog —
 * same card, same Escape handling.
 */
export function ExternalConfirmDialog({
  title, hint, action, cancel, danger = false, note = null, onConfirm, onCancel,
}: Props) {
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
    <div className="ext-storage-conflict" role="dialog" aria-modal="true" aria-label={title}>
      <div className="ext-storage-conflict__card">
        <header className="ext-storage-conflict__head">
          <span className={`ext-storage-conflict__badge${
            danger ? " ext-storage-conflict__badge--danger" : ""}`}>
            {danger ? <TriangleAlert size={12} {...ICON} /> : <ShieldAlert size={12} {...ICON} />}
          </span>
          <strong>{title}</strong>
          <span className="ext-storage-conflict__step" />
          <button type="button" className="ext-storage-icon-button" aria-label={cancel}
            title={cancel} onClick={onCancel}>
            <X size={12} {...ICON} />
          </button>
        </header>
        <p className="ext-storage-conflict__hint">{hint}</p>
        {note && <p className="ext-storage-conflict__note">{note}</p>}
        <div className="ext-storage-confirm__actions">
          <button type="button" className="ext-storage-button" onClick={onCancel}>{cancel}</button>
          <button type="button"
            className={`ext-storage-button${danger ? " ext-storage-button--danger" : " ext-storage-button--primary"}`}
            // The confirm button is the one the keyboard lands on.
            autoFocus
            onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Safe-removal confirmation, shared by the volume list and the file toolbar so both
 * ask the same question in the same words.
 */
export function useEjectConfirm() {
  const t = useTranslation().externalStorage;
  const [pending, setPending] = useState<ExternalDevice | null>(null);
  const kindLabel: Record<ExternalDeviceKind, string> = {
    flash: t.kindFlash, card: t.kindCard, drive: t.kindDrive,
  };

  const dialog = pending ? (
    <ExternalConfirmDialog
      title={t.ejectTitle}
      hint={t.ejectConfirm(deviceTitle(pending, kindLabel))}
      action={t.eject}
      cancel={t.cancel}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const id = pending.id;
        setPending(null);
        void ejectDevice(id);
      }}
    />
  ) : null;

  return { request: (device: ExternalDevice) => setPending(device), dialog };
}
