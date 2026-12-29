import { useState, useSyncExternalStore } from "react";
import { HardDrive, RefreshCw } from "lucide-react";
import { useTranslation } from "../../i18n";
import { ExternalConfirmDialog } from "../external-storage";
import { HardDiskIcon } from "../external-storage/DeviceIcons.tsx";
import { ExternalStorageIslandPanel } from "../external-storage/ExternalStorageIslandPanel.tsx";
import { refreshDevices } from "../external-storage/store.ts";
import { useExternalStorage } from "../external-storage/useExternalStorage.ts";
import { LocalDiskPanel, useLocalDisk, useLocalDiskWatcher } from "../local-disk/index.ts";
import { refreshDrives } from "../local-disk/store.ts";
import { getDiskTab, setDiskTab, subscribeDiskTab, type DiskTab } from "../local-disk/storage.ts";
import { DiskSearch } from "./DiskSearch.tsx";
import { openEverythingPath, type EverythingHit } from "./api.ts";
import "./DiskManagementPanel.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/**
 * The Disk Management plugin page: local disks are the primary view, and
 * external storage is one of its sub-features. The external panel itself is
 * rendered unchanged, so insert prompts, eject and file actions keep working.
 *
 * The tab row owns the page name, the item count and refresh, so neither
 * sub-feature needs a header row inside its panel.
 */
export function DiskManagementPanel() {
  const t = useTranslation().diskManagement;
  const ext = useTranslation().externalStorage;
  const tab = useSyncExternalStore(subscribeDiskTab, getDiskTab, getDiskTab);
  const external = useExternalStorage();
  const local = useLocalDisk();
  const pending = external.pendingIds.length;
  const [opening, setOpening] = useState<EverythingHit | null>(null);

  useLocalDiskWatcher(true);

  const choose = (next: DiskTab) => { setDiskTab(next); };
  const refreshLabel = tab === "local" ? t.local.refresh : ext.refresh;
  const refresh = tab === "local" ? refreshDrives : refreshDevices;

  return (
    <div className="disk-mgmt">
      <div className="disk-mgmt-tabs" role="tablist" aria-label={t.localTab}>
        <button type="button" role="tab" aria-selected={tab === "local"}
          className={`disk-mgmt-tab${tab === "local" ? " disk-mgmt-tab--active" : ""}`}
          onClick={() => choose("local")}>
          <HardDrive size={12} {...ICON} />
          <span>{t.localTab}</span>
          {local.drives.length > 0 && (
            <span className="disk-mgmt-tab__count" title={t.local.drives(local.drives.length)}>
              {local.drives.length}
            </span>
          )}
        </button>
        <button type="button" role="tab" aria-selected={tab === "external"}
          className={`disk-mgmt-tab${tab === "external" ? " disk-mgmt-tab--active" : ""}`}
          onClick={() => choose("external")}>
          <HardDiskIcon size={13} {...ICON} />
          <span>{t.externalTab}</span>
          {pending > 0
            ? <span className="disk-mgmt-tab__badge">{t.pendingCount(pending)}</span>
            : external.devices.length > 0 && (
              <span className="disk-mgmt-tab__count" title={ext.devices(external.devices.length)}>
                {external.devices.length}
              </span>
            )}
        </button>
        <DiskSearch onConfirmOpen={setOpening} />
        <button type="button" className="disk-mgmt-tab-action"
          title={refreshLabel} aria-label={refreshLabel} onClick={() => void refresh()}>
          <RefreshCw size={13} {...ICON} />
        </button>
      </div>
      <div className="disk-mgmt-body" role="tabpanel">
        {tab === "local" ? <LocalDiskPanel /> : <ExternalStorageIslandPanel />}
      </div>
      {opening && (
        <ExternalConfirmDialog
          title={t.search.openRiskTitle} hint={t.search.openRiskHint(opening.path)}
          action={ext.openRiskAction} cancel={ext.cancel} danger
          onCancel={() => setOpening(null)}
          onConfirm={() => {
            setOpening(null);
            void openEverythingPath(opening.path).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
