import { useState, useSyncExternalStore } from "react";
import { ChevronDown, HardDrive } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import {
  formatExternalSize,
} from "../external-storage/types.ts";
import { browseDrive, showDriveInExplorer } from "./store.ts";
import { getDrivesExpanded, setDrivesExpanded, subscribeDrivesExpanded } from "./storage.ts";
import { useLocalDisk } from "./useLocalDisk.ts";
import { driveTitle, usedPercent, type LocalDrive } from "./types.ts";
import "../external-storage/ExternalStorageIslandPanel.css";
import "../external-storage/ExternalStorageOverlays.css";
import "./LocalDiskPanel.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;
const PRIMARY_LIMIT = 4;

/** Landing page: two drives per row, two rows at most, the rest folded behind a toggle. */
export function LocalDiskHome() {
  const t = useTranslation().diskManagement.local;
  const { locale } = useLocale();
  const state = useLocalDisk();
  const expanded = useSyncExternalStore(subscribeDrivesExpanded, getDrivesExpanded, getDrivesExpanded);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = state.drives.find((drive) => drive.id === picked) ?? null;

  if (state.drives.length === 0) {
    return (
      <section className="ext-storage-panel ext-storage-panel--idle" aria-label={t.title}>
        <div className="ext-storage-idle">
          <HardDrive size={26} {...ICON} />
          <p>{t.noDrives}</p>
          <span>{t.noDrivesHint}</span>
        </div>
      </section>
    );
  }

  const primary = state.drives.slice(0, PRIMARY_LIMIT);
  const rest = state.drives.slice(PRIMARY_LIMIT);

  const card = (drive: LocalDrive) => {
    const percent = usedPercent(drive);
    const sizeLine = `${t.usedOf(formatExternalSize(drive.totalBytes - drive.freeBytes, locale),
      formatExternalSize(drive.totalBytes, locale))} · ${t.usedPercent(percent)}`;
    return (
      <div key={drive.id} role="listitem"
        className={`ext-storage-home${drive.id === picked ? " ext-storage-home--selected" : ""}`}>
        <button type="button" className="ext-storage-home__main"
          onClick={() => setPicked(drive.id)} onDoubleClick={() => browseDrive(drive.id)}>
          <span className="ext-storage-home__icon"><HardDrive size={18} {...ICON} /></span>
          <span className="ext-storage-home__body">
            <strong>{driveTitle(drive)} · {drive.letter}</strong>
            <span className="ext-storage-meter" aria-hidden="true">
              <span className="ext-storage-meter__fill" style={{ width: `${percent}%` }} />
            </span>
            <span title={sizeLine}>{sizeLine}</span>
            <span className="ext-storage-detail">{t.detail(
              drive.fileSystem || "—",
              t.busNames[drive.bus] || t.busNames.unknown,
            )}</span>
          </span>
        </button>
      </div>
    );
  };

  // The sub-feature tab above names this page and carries the drive count;
  // there is no header row taking space away from the grid.
  return (
    <section className="ext-storage-panel" aria-label={t.title}>
      <div className="ext-storage-homes local-disk-homes" role="list">
        {primary.map(card)}
      </div>
      {rest.length > 0 && (
        <button type="button" className={`local-disk-fold${expanded ? " local-disk-fold--open" : ""}`}
          aria-expanded={expanded} onClick={() => setDrivesExpanded(!expanded)}>
          <ChevronDown size={12} {...ICON} />
          <span>{expanded ? t.foldLess : t.foldMore(rest.length)}</span>
        </button>
      )}
      {expanded && rest.length > 0 && (
        <div className="ext-storage-homes local-disk-homes local-disk-homes--more" role="list">
          {rest.map(card)}
        </div>
      )}
      <div className="ext-storage-actions ext-storage-actions--home">
        <button type="button" className="ext-storage-button ext-storage-button--primary"
          disabled={!chosen} onClick={() => chosen && browseDrive(chosen.id)}>{t.browseAction}</button>
        <button type="button" className="ext-storage-button" disabled={!chosen}
          onClick={() => chosen && showDriveInExplorer(chosen.letter)}>{t.openDrive}</button>
      </div>
      <p className="ext-storage-hint local-disk-hint">{t.hint}</p>
    </section>
  );
}
