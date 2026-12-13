import type { ReactNode } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { acceptDevice, ignoreDevice, snoozeDevice } from "./store";
import { HardDiskIcon } from "./DeviceIcons";
import { formatExternalSize, SNOOZE_OPTIONS, type ExternalDevice } from "./types";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

type Props = {
  device: ExternalDevice;
  /** How many drives are waiting behind this one; the head shows the count. */
  waiting: number;
  toast: ReactNode;
  snoozeOpen: boolean;
  snoozeMinutes: number;
  setSnoozeOpen: (open: boolean) => void;
  setSnoozeMinutes: (minutes: number) => void;
};

/**
 * The card the island shows when a drive is plugged in but nothing is being browsed:
 * which drive, how much room, and the three answers (read / no / later).
 */
export function ExternalStorageAsk({
  device, waiting, toast, snoozeOpen, snoozeMinutes, setSnoozeOpen, setSnoozeMinutes,
}: Props) {
  const t = useTranslation().externalStorage;
  const { locale } = useLocale();

  return (
    <section className="ext-storage-panel" aria-label={t.title}>
      <header className="ext-storage-panel__head">
        <HardDiskIcon size={14} />
        <strong>{t.detected}</strong>
        {waiting > 1 && <span className="ext-storage-count">×{waiting}</span>}
      </header>
      <div className="ext-storage-device">
        <span className="ext-storage-device__letter">{device.letter}</span>
        <span className="ext-storage-device__body">
          <span className="ext-storage-device__name">{device.label || t.title}</span>
          <span className="ext-storage-device__meta">
            {formatExternalSize(device.totalBytes, locale)} · {formatExternalSize(device.freeBytes, locale)}
          </span>
        </span>
      </div>
      <p className="ext-storage-ask">{t.askRead}</p>
      <div className="ext-storage-actions">
        <button type="button" className="ext-storage-button ext-storage-button--primary" onClick={() => acceptDevice(device.id)}>
          <Check size={12} {...ICON} />{t.yes}
        </button>
        <button type="button" className="ext-storage-button" onClick={() => ignoreDevice(device.id)}>
          <X size={12} {...ICON} />{t.no}
        </button>
        <button type="button" className="ext-storage-button" onClick={() => setSnoozeOpen(!snoozeOpen)}>
          <RefreshCw size={12} {...ICON} />{t.later}
        </button>
      </div>
      {snoozeOpen ? (
        <div className="ext-storage-snooze">
          <span className="ext-storage-snooze__label">{t.laterPick}</span>
          <div className="ext-storage-snooze__options">
            {SNOOZE_OPTIONS.map((minutes) => (
              <button key={minutes} type="button"
                className={`ext-storage-chip${minutes === snoozeMinutes ? " ext-storage-chip--active" : ""}`}
                onClick={() => setSnoozeMinutes(minutes)}>
                {t.laterDone(minutes)}
              </button>
            ))}
          </div>
          <button type="button" className="ext-storage-button ext-storage-button--primary"
            onClick={() => { snoozeDevice(device.id, snoozeMinutes); setSnoozeOpen(false); }}>
            {t.laterConfirm}
          </button>
        </div>
      ) : (
        <p className="ext-storage-hint">{t.noHint}</p>
      )}
      {toast}
    </section>
  );
}
