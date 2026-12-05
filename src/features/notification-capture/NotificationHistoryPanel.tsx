import { useEffect, useState } from "react";
import { CheckCheck, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { refreshWhenVisible } from "../../lib/refreshWhenVisible";
import { getNotificationHistory, clearNotificationHistory, removeCaptured, listenCaptureChanged, type Captured } from "./api";
import "./NotificationHistoryPanel.css";

/** The island's right-most page: every captured notification, persisted, newest first. */
export function NotificationHistoryPanel() {
  const t = useTranslation();
  const [items, setItems] = useState<Captured[]>([]);
  const load = () => { void getNotificationHistory().then(setItems).catch(() => {}); };
  useEffect(() => {
    load();
    let off: (() => void) | undefined;
    let cancelled = false;
    void listenCaptureChanged(load).then((unlisten) => {
      if (cancelled) unlisten();
      else off = unlisten;
    }).catch(() => {});
    const stopVisibilityRefresh = refreshWhenVisible(load);
    return () => { cancelled = true; off?.(); stopVisibilityRefresh(); };
  }, []);
  return (
    <div className="nh-panel">
      <div className="nh-panel__head">
        <span className="nh-panel__title">{t.island.pageNames.history}</span>
        <button className="icon-button" type="button" aria-label={t.messages.clearAll} title={t.messages.clearAll}
          disabled={items.length === 0} onClick={() => void clearNotificationHistory().then(load).catch(() => {})}>
          <CheckCheck size={16} strokeWidth={1.5} absoluteStrokeWidth />
        </button>
      </div>
      {items.length === 0 ? <p className="nh-panel__empty">{t.settings.messageSources.historyEmpty}</p> : (
        <div className="nh-panel__list" role="list">
          {items.map((h) => (
            <div className="nh-row" key={h.id} role="listitem">
              <div className="nh-row__text">
                <span className="nh-row__title">{h.title || h.appId}</span>
                <span className="nh-row__meta">{h.appId} · {new Date(h.createdAt).toLocaleTimeString(t.localeTag)}</span>
                {h.body && <span className="nh-row__body">{h.body}</span>}
              </div>
              <button className="icon-button" type="button" aria-label={h.title || h.appId}
                onClick={() => void removeCaptured(h.id).then(load).catch(() => {})}>
                <X size={14} strokeWidth={1.5} absoluteStrokeWidth />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
