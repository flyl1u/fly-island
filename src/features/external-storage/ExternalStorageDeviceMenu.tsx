import { useEffect } from "react";
import { Check } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { browseDevice } from "./store";
import { useExternalStorage } from "./useExternalStorage";
import { DeviceKindIcon } from "./DeviceIcons";
import { deviceTitle, formatExternalSize, type ExternalDeviceKind } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/** The drop-down behind the drive icon in the header: switch between volumes. */
export function ExternalStorageDeviceMenu({ onClose }: { onClose: () => void }) {
  const t = useTranslation().externalStorage;
  const { locale } = useLocale();
  const state = useExternalStorage();
  const kindLabel: Record<ExternalDeviceKind, string> = {
    flash: t.kindFlash, card: t.kindCard, drive: t.kindDrive,
  };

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
      <div className="ext-storage-menu" role="menu" aria-label={t.switchDevice}>
        {state.devices.map((device) => {
          const active = device.id === state.browsingId;
          return (
            <button key={device.id} type="button" role="menuitemradio" aria-checked={active}
              className={`ext-storage-menu__item${active ? " ext-storage-menu__item--active" : ""}`}
              onClick={() => { if (!active) browseDevice(device.id); onClose(); }}>
              <span className="ext-storage-menu__icon"><DeviceKindIcon kind={device.kind} size={13} /></span>
              <span className="ext-storage-menu__label">
                <strong>{deviceTitle(device, kindLabel)}</strong>
                <span>{device.letter} · {t.freeOf(
                  formatExternalSize(device.freeBytes, locale),
                  formatExternalSize(device.totalBytes, locale),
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
