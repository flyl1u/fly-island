import { useMemo } from "react";
import { useNativePluginStates, usePlugins, usePluginsReady } from "../plugins";
import { PLUGIN_MARKET_ENABLED, PLUGIN_RUNTIME_ENABLED } from "../releaseFlags";
import { barPluginPagesFrom, type BarPageRegistry, type NativeBarPage } from "./barRegistry";

export function useBarPageRegistry(): BarPageRegistry {
  const { installed } = useNativePluginStates();
  const plugins = usePlugins();
  const loaded = usePluginsReady();
  return useMemo(() => {
    const native: NativeBarPage[] = [
      ...(installed.battery ? ["battery" as const] : []),
      ...(installed.offWorkCountdown ? ["offWorkCountdown" as const] : []),
      ...(installed.clockWeather ? ["forecast" as const] : []),
    ];
    return {
      native: PLUGIN_MARKET_ENABLED ? native : null,
      plugins: PLUGIN_RUNTIME_ENABLED && loaded ? barPluginPagesFrom(plugins.registry.installed) : null,
      ready: loaded,
      hasPluginMessages: PLUGIN_RUNTIME_ENABLED && Object.values(plugins.registry.installed)
        .some((plugin) => plugin.enabled && plugin.manifest.contributes.includes("notifications")),
    };
  }, [installed, plugins.registry, loaded]);
}
