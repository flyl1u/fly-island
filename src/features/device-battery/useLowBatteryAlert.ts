import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readDeviceBatteries } from "./api";
import { BATTERY_ALERT_MS, createLowBatteryState, takeLowBatteryAlert, type BatteryAlert } from "./lowBattery";
import type { BatterySnapshot } from "./model";
import { useDeviceBatterySettings } from "./storage";

const SCAN_INTERVAL_MS = 180_000;

export function useLowBatteryAlert(enabled: boolean, canShow: boolean): BatteryAlert | null {
  const { enabled: alertsOn, percent: threshold } = useDeviceBatterySettings().lowBattery;
  const canScan = enabled && canShow;
  const canAlert = canScan && alertsOn;
  const [alert, setAlert] = useState<BatteryAlert | null>(null);
  const state = useRef(createLowBatteryState());
  const latestScan = useRef<{ snapshot: BatterySnapshot; evaluated: boolean; at: number } | null>(null);
  const lastScan = useRef(-Infinity);
  const scanning = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const evaluate = useEffectEvent(() => {
    const reading = latestScan.current;
    // Turned off, nothing scans: a reading from before that may no longer be true. The scan that
    // turning it back on starts brings a fresh one.
    if (!canAlert || !reading || performance.now() - reading.at > SCAN_INTERVAL_MS) return;
    const { devices, errors } = reading.snapshot;
    // A partial or failed scan can temporarily omit a device. Do not rearm it.
    if (errors.length > 0 && devices.length === 0) return;
    const next = takeLowBatteryAlert(state.current, devices, errors.length === 0, threshold, { recheck: reading.evaluated });
    reading.evaluated = true;
    if (next) setAlert(next);
  });

  const scan = useEffectEvent(async () => {
    const now = performance.now();
    if (!canAlert || scanning.current || now - lastScan.current < SCAN_INTERVAL_MS) return;
    // Count the attempt at launch so effect cleanup or failure cannot bypass the throttle.
    lastScan.current = now;
    scanning.current = true;
    try {
      const snapshot = await readDeviceBatteries();
      if (!mounted.current) return;
      latestScan.current = { snapshot, evaluated: false, at: now };
      evaluate();
    } catch {
      // A failed scan cannot confirm the previous reading is still current.
      latestScan.current = null;
    } finally {
      scanning.current = false;
    }
  });

  useEffect(() => {
    if (!canScan) return;
    void scan();
    const timer = window.setInterval(() => { void scan(); }, SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [canScan]);

  useEffect(() => {
    if (!canAlert) { setAlert(null); return; }
    evaluate();
    void scan();
  }, [canAlert, threshold]);

  useEffect(() => {
    if (alert === null) return;
    const timer = window.setTimeout(() => setAlert(null), BATTERY_ALERT_MS);
    return () => window.clearTimeout(timer);
  }, [alert]);

  return canAlert ? alert : null;
}
