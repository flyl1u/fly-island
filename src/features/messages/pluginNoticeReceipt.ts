import type { PluginNotification } from "../plugins";

export type PluginNoticeReceipt = { pluginId: string; action: string };
export function isBatteryReceiptNotice(n: PluginNotification & { pluginId: string }): boolean {
  return n.pluginId === "wireless-battery" && n.sourceId === "battery" && n.id.startsWith("low-battery-")
    && (n.action === `ack-low-battery:${n.id}` || n.action === `shown-low-battery:${n.id}`);
}
export function pendingBatteryReceipt(n: PluginNotification & { pluginId: string }): PluginNoticeReceipt | null {
  return isBatteryReceiptNotice(n) && n.action === `ack-low-battery:${n.id}` ? { pluginId: n.pluginId, action: n.action } : null;
}
