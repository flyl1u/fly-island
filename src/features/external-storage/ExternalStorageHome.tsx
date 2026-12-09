import { useState } from "react";
import { ArrowUpFromLine } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { browseDevice } from "./store";
import { useExternalStorage } from "./useExternalStorage";
import { DeviceKindIcon, HardDiskIcon } from "./DeviceIcons";
import { useEjectConfirm } from "./ExternalConfirm";
import { deviceTitle, formatExternalSize, type ExternalDevice, type ExternalDeviceKind } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/**
 * The landing page: one card per connected volume, double-clicked into. Also
 * stands in for the idle page while nothing is plugged in.
 */
export function ExternalStorageHome() {
  const t = useTranslation().externalStorage;
  const { locale } = useLocale();
  const state = useExternalStorage();
  const [picked, setPicked] = useState<string | null>(null);
  const ejectConfirm = useEjectConfirm();
  const silent = state.devices.find((device) => state.ignoredIds.includes(device.id));

  if (state.devices.length === 0) {
    return (
      <section className="ext-storage-panel ext-storage-panel--idle" aria-label={t.title}>
        <header className="ext-storage-panel__head">
          <HardDiskIcon size={14} />
          <strong>{t.title}</strong>
        </header>
        <div className="ext-storage-idle">
          <HardDiskIcon size={26} />
          <p>{t.waiting}</p>
          <span>{silent ? `${silent.letter} · ${t.noHint}` : t.idleHint}</span>
        </div>
      </section>
    );
  }

  const kindLabel: Record<ExternalDeviceKind, string> = {
    flash: t.kindFlash, card: t.kindCard, drive: t.kindDrive,
  };
  const chosen = state.devices.find((device) => device.id === picked) ?? null;

  const eject = (device: ExternalDevice) => ejectConfirm.request(device);

  return (
    <section className="ext-storage-panel" aria-label={t.title}>
      <header className="ext-storage-panel__head">
        <HardDiskIcon size={14} />
        <strong>{t.title}</strong>
        <span className="ext-storage-path">{t.devices(state.devices.length)}</span>
      </header>
      <div className="ext-storage-homes" role="list">
        {state.devices.map((device) => (
          <div key={device.id} role="listitem"
            className={`ext-storage-home${device.id === picked ? " ext-storage-home--selected" : ""}`}>
            <button type="button" className="ext-storage-home__main"
              onClick={() => setPicked(device.id)} onDoubleClick={() => browseDevice(device.id)}>
              <span className="ext-storage-home__icon"><DeviceKindIcon kind={device.kind} size={20} /></span>
              <span className="ext-storage-home__body">
                {/* Title is the volume's own name; the letter lives in the detail line. */}
                <strong>{deviceTitle(device, kindLabel)}</strong>
                <span>{device.letter} · {kindLabel[device.kind]} · {t.freeOf(
                  formatExternalSize(device.freeBytes, locale),
                  formatExternalSize(device.totalBytes, locale),
                )}</span>
              </span>
            </button>
            {device.id === picked && (
              <button type="button" className="ext-storage-icon-button" title={t.eject} aria-label={t.eject}
                onClick={() => eject(device)}>
                <ArrowUpFromLine size={13} {...ICON} />
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="ext-storage-hint">{chosen ? t.homeEjectHint : t.homeHint}</p>
      {ejectConfirm.dialog}
    </section>
  );
}
