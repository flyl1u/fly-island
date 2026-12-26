import { useEffect } from "react";
import { Check, HardDrive } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { formatExternalSize } from "../external-storage/types.ts";
import { browseDrive } from "./store.ts";
import { driveTitle } from "./types.ts";
import { useLocalDisk } from "./useLocalDisk.ts";
import "../external-storage/ExternalStorageIslandPanel.css";
import "../external-storage/ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/** The drop-down behind the drive icon in the local disk header: switch between fixed drives. */
export function LocalDiskDriveMenu({ onClose }: { onClose: () => void }) {
  const t = useTranslation().diskManagement.local;
  const { locale } = useLocale();
  const state = useLocalDisk();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <>
      <span className="ext-storage-menu__backdrop" onClick={onClose} />
      <div className="ext-storage-menu" role="menu" aria-label={t.title}>
        {state.drives.map((drive) => {
          const active = drive.id === state.browsingId;
          return (
            <button key={drive.id} type="button" role="menuitemradio" aria-checked={active}
              className={`ext-storage-menu__item${active ? " ext-storage-menu__item--active" : ""}`}
              onClick={() => {
                if (!active) browseDrive(drive.id);
                onClose();
              }}>
              <span className="ext-storage-menu__icon"><HardDrive size={13} {...ICON} /></span>
              <span className="ext-storage-menu__label">
                <strong>{driveTitle(drive)}</strong>
                <span>{drive.letter} · {t.usedOf(
                  formatExternalSize(drive.totalBytes - drive.freeBytes, locale),
                  formatExternalSize(drive.totalBytes, locale),
                )}</span>
              </span>
              {active && <Check size={11} {...ICON} />}
            </button>
          );
        })}
      </div>
    </>
  );
}
