import { useEffect, useState } from "react";
import type { MessagePreview } from "./messagePreview";
import type { OwnedNotification } from "./pluginNotifications";
import { pendingBatteryReceipt } from "./pluginNoticeReceipt";

/** Pending low battery events wait for an unoccupied preview slot; their age does not consume them. */
export function useDeferredBatteryNotice(items: readonly OwnedNotification[], enabled: boolean, seconds = 8): MessagePreview | null {
  const candidate = enabled ? items.find((notice) => pendingBatteryReceipt(notice)) : undefined;
  const [shown, setShown] = useState<MessagePreview | null>(null);
  const stillLive = !shown?.pluginReceipt || items.some((n) => n.pluginId === shown.pluginReceipt?.pluginId
    && `ack-low-battery:${n.id}` === shown.pluginReceipt.action);
  useEffect(() => {
    if (!enabled || !stillLive) { setShown(null); return; }
    if (shown || !candidate) return;
    setShown({ source: "plugin", title: candidate.title || candidate.appName, body: candidate.body,
      receivedAt: Date.now(), pluginReceipt: pendingBatteryReceipt(candidate) ?? undefined });
  }, [enabled, shown, candidate, stillLive]);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), Math.max(0, shown.receivedAt + seconds * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [shown, seconds]);
  return enabled && stillLive ? shown : null;
}
