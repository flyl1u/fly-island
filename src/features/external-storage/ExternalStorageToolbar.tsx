import { useState } from "react";
import {
  ArrowLeft, ArrowUpDown, ArrowUpFromLine, Check, ClipboardPaste, ExternalLink, LayoutGrid, List, RefreshCw,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import { goUp, loadDirectory, openCurrentFolderInExplorer, pasteIntoCurrent, setPreferences } from "./store";
import { pendingConflicts } from "./state";
import { useEjectConfirm } from "./ExternalConfirm";
import { useExternalStorage } from "./useExternalStorage";
import { EXTERNAL_SORT_KEYS, type ExternalSortKey } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

type Props = {
  selectedCount: number;
  /** Scrollbar width, mirrored so the eject button lines up with the list below. */
  padRight: number;
};

/** Left-to-right: navigation, paste, view toggle, sort, Explorer, then eject on the far right. */
export function ExternalStorageToolbar({ selectedCount, padRight }: Props) {
  const t = useTranslation().externalStorage;
  const state = useExternalStorage();
  const [sortOpen, setSortOpen] = useState(false);
  const ejectConfirm = useEjectConfirm();
  const iconsView = state.preferences.view === "icons";
  const conflict = pendingConflicts(state.pasteConflict) > 0;
  const sortLabels: Record<ExternalSortKey, string> = {
    name: t.sortName, modified: t.sortModified, size: t.sortSize,
  };

  const eject = () => {
    const device = state.devices.find((item) => item.id === state.browsingId);
    if (device) ejectConfirm.request(device);
  };

  return (
    <div className="ext-storage-toolbar" style={padRight ? { paddingRight: padRight } : undefined}>
      <button type="button" className="ext-storage-icon-button" title={
        state.path ? t.back : state.devices.length > 1 ? t.backHome : t.rootHere
      } aria-label={t.back} onClick={goUp}>
        <ArrowLeft size={13} {...ICON} />
      </button>
      <button type="button" className="ext-storage-icon-button" title={t.refresh} aria-label={t.refresh}
        disabled={state.busy} onClick={() => void loadDirectory(state.path)}>
        <RefreshCw size={13} {...ICON} />
      </button>
      <button type="button" className="ext-storage-icon-button" title={t.paste} aria-label={t.paste}
        disabled={!state.path || state.clipboard.count === 0 || state.busy || conflict}
        onClick={() => void pasteIntoCurrent(t.copySuffix)}>
        <ClipboardPaste size={13} {...ICON} />
      </button>
      <button type="button" className="ext-storage-icon-button"
        title={`${t.view} · ${iconsView ? t.viewIcons : t.viewList}`}
        aria-label={iconsView ? t.viewList : t.viewIcons}
        onClick={() => setPreferences({ view: iconsView ? "list" : "icons" })}>
        {iconsView ? <List size={13} {...ICON} /> : <LayoutGrid size={13} {...ICON} />}
      </button>
      <span className="ext-storage-toolbar__menu">
        <button type="button" className="ext-storage-icon-button"
          title={`${t.sort} · ${sortLabels[state.preferences.sortKey]}`}
          aria-label={t.sort} aria-haspopup="menu" aria-expanded={sortOpen}
          onClick={() => setSortOpen(!sortOpen)}>
          <ArrowUpDown size={13} {...ICON} />
        </button>
        {sortOpen && (
          <>
            <span className="ext-storage-menu__backdrop" onClick={() => setSortOpen(false)} />
            <div className="ext-storage-menu ext-storage-menu--sort" role="menu" aria-label={t.sort}>
              {EXTERNAL_SORT_KEYS.map((key) => (
                <button key={key} type="button" role="menuitemradio"
                  aria-checked={key === state.preferences.sortKey}
                  className={`ext-storage-menu__item${
                    key === state.preferences.sortKey ? " ext-storage-menu__item--active" : ""}`}
                  onClick={() => setPreferences({ sortKey: key })}>
                  <span className="ext-storage-menu__label"><strong>{sortLabels[key]}</strong></span>
                  {key === state.preferences.sortKey && <Check size={11} {...ICON} />}
                </button>
              ))}
              <div className="ext-storage-menu__direction">
                <button type="button"
                  className={`ext-storage-chip${state.preferences.sortAsc ? " ext-storage-chip--active" : ""}`}
                  onClick={() => setPreferences({ sortAsc: true })}>{t.sortAsc}</button>
                <button type="button"
                  className={`ext-storage-chip${state.preferences.sortAsc ? "" : " ext-storage-chip--active"}`}
                  onClick={() => setPreferences({ sortAsc: false })}>{t.sortDesc}</button>
              </div>
            </div>
          </>
        )}
      </span>
      <span className="ext-storage-toolbar__spacer" />
      {selectedCount > 0 && <span className="ext-storage-selected">{selectedCount}</span>}
      <button type="button" className="ext-storage-icon-button" title={t.openInExplorer}
        aria-label={t.openInExplorer} onClick={openCurrentFolderInExplorer}>
        <ExternalLink size={13} {...ICON} />
      </button>
      <button type="button" className="ext-storage-icon-button" title={t.eject} aria-label={t.eject}
        onClick={eject}>
        <ArrowUpFromLine size={13} {...ICON} />
      </button>
      {ejectConfirm.dialog}
    </div>
  );
}
