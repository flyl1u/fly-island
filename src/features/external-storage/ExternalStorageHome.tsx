import { useState } from "react";
import { useLocale, useTranslation } from "../../i18n";
import { browseDevice, openDeviceInExplorer } from "./store";
import { useExternalStorage } from "./useExternalStorage";
import { DeviceKindIcon, HardDiskIcon } from "./DeviceIcons";
import { useEjectConfirm } from "./ExternalConfirm";
import { deviceTitle, formatExternalSize, type ExternalDevice, type ExternalDeviceKind } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

/** How full a volume is, matching the meter on the local disk cards. */
function usedPercent(device: ExternalDevice): number {
  if (device.totalBytes <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(
    (device.totalBytes - device.freeBytes) / device.totalBytes * 100,
  )));
}

/**
 * The landing page: two cards per row, matching the local disk grid. Also
 * stands in for the idle page while nothing is plugged in. The sub-feature tab
 * above already names the page and carries the count, so there is no header row.
 */
export function ExternalStorageHome() {
  const t = useTranslation().externalStorage;
  const d = useTranslation().diskManagement.local;
  const { locale } = useLocale();
  const state = useExternalStorage();
  const [picked, setPicked] = useState<string | null>(null);
  const ejectConfirm = useEjectConfirm();
  const silent = state.devices.find((device) => state.ignoredIds.includes(device.id));

  if (state.devices.length === 0) {
    return (
      <section className="ext-storage-panel ext-storage-panel--idle" aria-label={t.title}>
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

  const card = (device: ExternalDevice) => {
    const capacity = t.freeOf(
      formatExternalSize(device.freeBytes, locale),
      formatExternalSize(device.totalBytes, locale),
    );
    const percent = usedPercent(device);
    // The used percentage sits after the capacity, separated the same way as
    // the local disk card's "used of total · percentage" line.
    const sizeLine = `${capacity} · ${d.usedPercent(percent)}`;
    // A volume named after its own kind ("闪存卡") already says the type in the
    // title and in the icon; showing it again below would be duplicate content.
    const kind = kindLabel[device.kind];
    const showKind = Boolean(device.label) && device.label.toLowerCase() !== kind.toLowerCase();
    return (
      <div key={device.id} role="listitem"
        className={`ext-storage-home${device.id === picked ? " ext-storage-home--selected" : ""}`}>
        <button type="button" className="ext-storage-home__main"
          onClick={() => setPicked(device.id)} onDoubleClick={() => browseDevice(device.id)}>
          <span className="ext-storage-home__icon"><DeviceKindIcon kind={device.kind} size={18} /></span>
          <span className="ext-storage-home__body">
            {/* Same four-line card as the local disk grid: name, meter, size, detail.
                The percentage is part of the size line, not a line of its own. */}
            <strong>{deviceTitle(device, kindLabel)} · {device.letter}</strong>
            <span className="ext-storage-meter" aria-hidden="true">
              <span className="ext-storage-meter__fill" style={{ width: `${percent}%` }} />
            </span>
            <span title={sizeLine}>{sizeLine}</span>
            {showKind && <span className="ext-storage-detail">{kind}</span>}
          </span>
        </button>
      </div>
    );
  };

  return (
    <section className="ext-storage-panel" aria-label={t.title}>
      <div className={`ext-storage-homes${state.devices.length > 4 ? " ext-storage-homes--scroll" : ""}`} role="list">
        {state.devices.map(card)}
      </div>
      <div className="ext-storage-actions ext-storage-actions--home">
        <button type="button" className="ext-storage-button ext-storage-button--primary"
          disabled={!chosen} onClick={() => chosen && browseDevice(chosen.id)}>{d.browseAction}</button>
        <button type="button" className="ext-storage-button" disabled={!chosen}
          onClick={() => chosen && openDeviceInExplorer(chosen.id)}>{d.openDrive}</button>
        {/* Eject lives in the shared action row: pick a card first, then eject. */}
        <button type="button" className="ext-storage-button" disabled={!chosen}
          onClick={() => chosen && ejectConfirm.request(chosen)}>{t.ejectAction}</button>
      </div>
      <p className="ext-storage-hint">{t.ejectHint}</p>
      {ejectConfirm.dialog}
    </section>
  );
}
