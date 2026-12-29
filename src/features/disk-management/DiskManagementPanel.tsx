import { useRef, useState, useSyncExternalStore } from "react";
import { HardDrive, RefreshCw } from "lucide-react";
import { useTranslation } from "../../i18n";
import { ExternalConfirmDialog } from "../external-storage";
import { HardDiskIcon } from "../external-storage/DeviceIcons.tsx";
import { ExternalStorageIslandPanel } from "../external-storage/ExternalStorageIslandPanel.tsx";
import { dismissRecovery as closeExternal, refreshDevices } from "../external-storage/store.ts";
import { diskErrorText } from "../external-storage/types.ts";
import { useExternalStorage } from "../external-storage/useExternalStorage.ts";
import { LocalDiskPanel, useLocalDisk, useLocalDiskWatcher } from "../local-disk/index.ts";
import { dismissRecovery as closeLocal, refreshDrives } from "../local-disk/store.ts";
import { getDiskTab, setDiskTab, subscribeDiskTab, type DiskTab } from "../local-disk/storage.ts";
import { DiskSearch } from "./DiskSearch.tsx";
import { openEverythingPath, type CheckedHit } from "./api.ts";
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
  const results = external.recovery ?? local.recovery;
  const review = ext.recovery;
  const [opening, setOpening] = useState<CheckedHit | null>(null);
  const [openError, setOpenError] = useState("");
  const submitting = useRef(false);

  const confirmOpen = async () => {
    if (!opening || submitting.current) return;
    submitting.current = true;
    setOpening(null);
    setOpenError("");
    try {
      await openEverythingPath(opening);
    } catch (reason) {
      setOpenError(String(reason));
    } finally {
      submitting.current = false;
    }
  };

  useLocalDiskWatcher(true);

  const choose = (next: DiskTab) => { setDiskTab(next); };
  const refreshLabel = tab === "local" ? t.local.refresh : ext.refresh;
  const refresh = tab === "local" ? refreshDrives : refreshDevices;

  return (
    <div className="disk-mgmt">
      <div className="disk-mgmt-tabs" inert={!!results || !!openError || !!opening} role="tablist" aria-label={t.localTab}>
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
      <div className="disk-mgmt-body" inert={!!results || !!opening || !!openError} role="tabpanel">
        {tab === "local" ? <LocalDiskPanel /> : <ExternalStorageIslandPanel />}
      </div>
      {results && (
        <div className="ext-storage-conflict" role="dialog" aria-modal="true" aria-label={review.title}
          onKeyDown={(event) => event.stopPropagation()}>
          <div className="ext-storage-conflict__card" style={{ overflowWrap: "anywhere", userSelect: "text" }}>
            <strong>{review.title}</strong>
            <p className="ext-storage-conflict__hint">{review.hint}</p>
            {results.map((row, index) => (
              <div className={row.error ? "ext-storage-conflict__note" : "ext-storage-conflict__hint"} key={index}>
                <strong>{review[row.status]}</strong> {row.source && <>{row.source} → </>}{row.target}
                {row.status === "check" && <div>{review.unverified}</div>}
                {row.backup && <div>{review.backup} · {row.backup}</div>}
                {row.staging && <div>{review.staging} · {row.staging}</div>}
                {row.error && <div>{diskErrorText(row.error, ext)}</div>}
              </div>
            ))}
            <button type="button" className="ext-storage-button" onClick={external.recovery ? closeExternal : closeLocal}>
              {review.close}
            </button>
          </div>
        </div>
      )}
      {openError && !opening && !results && (
        <div className="ext-storage-conflict" role="alertdialog" aria-modal="true" aria-label={t.search.actionFailed}>
          <div className="ext-storage-conflict__card">
            <p className="ext-storage-conflict__note">{t.search.actionFailed} · {openError}</p>
            <button type="button" className="ext-storage-button" onClick={() => setOpenError("")}>{t.search.close}</button>
          </div>
        </div>
      )}
      {opening && !results && (
        <ExternalConfirmDialog
          title={t.search.openRiskTitle} hint={t.search.openRiskHint(opening.hit.path)}
          action={ext.openRiskAction} cancel={ext.cancel} danger
          onCancel={() => setOpening(null)}
          onConfirm={() => void confirmOpen()}
        />
      )}
    </div>
  );
}
