import { useEffect, useRef, useState } from "react";
import { runPluginAction } from "../plugins";
import type { OwnedNotification } from "./pluginNotifications";
import { isBatteryReceiptNotice, pendingBatteryReceipt } from "./pluginNoticeReceipt";
import { usePluginNoticeReceipt } from "./usePluginNoticeReceipt";
import { MessageCard } from "./MessageCard";

export function PluginNotificationCard({ notice, onError, active = true }: { notice: OwnedNotification; onError: (message: string) => void; active?: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const receipt = pendingBatteryReceipt(notice);
  const needsReceipt = receipt !== null;
  useEffect(() => {
    if (!element.current || !needsReceipt) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting && entry.intersectionRatio >= 0.5), { threshold: [0, 0.5] });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [needsReceipt]);
  usePluginNoticeReceipt(receipt, active && visible, element);
  return <div ref={element}><MessageCard source="plugin" icon={notice.icon} name={notice.title || notice.appName} timestamp={notice.receivedAt} body={notice.body}
    onOpen={notice.action && !isBatteryReceiptNotice(notice) ? () => {
      onError("");
      void runPluginAction(notice.pluginId, notice.action!).catch((error: unknown) => onError(String(error)));
    } : undefined} /></div>;
}
