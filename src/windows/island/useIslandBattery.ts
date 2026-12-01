import { getNotebookBattery } from "../../features/battery/api";
import { summarizeBattery } from "../../features/battery/display";
import type { BatteryPreferences } from "../../features/battery/preferences";
import { useBatterySnapshot } from "../../features/battery/useBatterySnapshot";
import { useNativePlugins } from "../../features/plugins";
import { isIslandVisible } from "./api";
import type { IslandMode, IslandPage } from "./types";

/** The battery, read while the Battery plugin is installed and the island can show it. */
export function useIslandBattery(
  { batteryHistoryEnabled, batteryHideWhenFull }: Pick<BatteryPreferences, "batteryHistoryEnabled" | "batteryHideWhenFull">,
  mode: IslandMode,
  page: IslandPage,
  isTucked: boolean,
) {
  const enabled = useNativePlugins().battery;
  const detailsPage = mode === "expanded" && page === "battery";
  const observing = mode === "collapsed" || detailsPage;
  const battery = useBatterySnapshot(
    { enabled, paused: isTucked, includeDetails: observing && !isTucked, recordHistory: batteryHistoryEnabled, observing },
    { read: getNotebookBattery, isVisible: isIslandVisible },
  );
  const { snapshot, estimate } = battery;
  const hideReadout = batteryHideWhenFull && snapshot !== null && summarizeBattery(snapshot, estimate).state === "full";
  return { ...battery, collapsedSnapshot: hideReadout ? null : snapshot };
}
