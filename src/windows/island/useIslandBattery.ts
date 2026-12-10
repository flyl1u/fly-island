import { useState } from "react";
import { getNotebookBattery } from "../../features/battery/api";
import { shouldHideFullReadout } from "../../features/battery/fullCharge";
import type { BatteryPreferences } from "../../features/battery/preferences";
import type { IslandSettings } from "../../features/appearance/types";
import { useBatterySnapshot } from "../../features/battery/useBatterySnapshot";
import { useNativePlugins } from "../../features/plugins";
import { isIslandVisible } from "./api";
import type { IslandMode, IslandPage } from "./types";

/** The battery, read while the Battery plugin is installed and the island can show it. */
export function useIslandBattery(
  { batteryHistoryEnabled, batteryHideWhenFull, batteryHideWhenFullInBar }: Pick<BatteryPreferences, "batteryHistoryEnabled" | "batteryHideWhenFull"> & Pick<IslandSettings, "batteryHideWhenFullInBar">,
  mode: IslandMode,
  page: IslandPage,
  isTucked: boolean,
) {
  const enabled = useNativePlugins().battery;
  const detailsPage = mode === "expanded" && page === "battery";
  const observing = mode === "collapsed" || detailsPage;
  const watchBar = mode === "expanded" && batteryHideWhenFullInBar;
  const battery = useBatterySnapshot(
    { enabled, paused: isTucked, includeDetails: observing && !isTucked, recordHistory: batteryHistoryEnabled, observing: observing || watchBar, watchBar },
    { read: getNotebookBattery, isVisible: isIslandVisible },
  );
  const { snapshot } = battery;
  // Hiding is sticky while the charge settles at the top, so it is carried rather than derived.
  const [hiddenAtFull, setHiddenAtFull] = useState(false);
  const hideReadout = shouldHideFullReadout(hiddenAtFull, snapshot, batteryHideWhenFull);
  if (hideReadout !== hiddenAtFull) setHiddenAtFull(hideReadout);
  return { ...battery, collapsedSnapshot: hideReadout ? null : snapshot };
}
