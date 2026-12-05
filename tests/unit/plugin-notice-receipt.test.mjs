import assert from "node:assert/strict";
import test from "node:test";
import { isBatteryReceiptNotice, pendingBatteryReceipt } from "../../src/features/messages/pluginNoticeReceipt.ts";

test("automatic receipts accept only the matching wireless battery event contract", () => {
  const event = { pluginId: "wireless-battery", sourceId: "battery", id: "low-battery-123", action: "ack-low-battery:low-battery-123" };
  assert.deepEqual(pendingBatteryReceipt(event), { pluginId: event.pluginId, action: event.action });
  assert.equal(isBatteryReceiptNotice({ ...event, action: "shown-low-battery:low-battery-123" }), true);
  assert.equal(pendingBatteryReceipt({ ...event, action: "shown-low-battery:low-battery-123" }), null);
  for (const changed of [{ pluginId: "another-plugin" }, { sourceId: "other" }, { action: null }, { action: "ack-low-battery:another-event" }, { id: "other-123" }]) {
    assert.equal(isBatteryReceiptNotice({ ...event, ...changed }), false);
    assert.equal(pendingBatteryReceipt({ ...event, ...changed }), null);
  }
});
