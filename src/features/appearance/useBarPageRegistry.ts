import { useMemo } from "react";
import { TRANSLATIONS } from "../../i18n";
import { useNativePluginStates, usePlugins, usePluginsReady } from "../plugins";
import { PLUGIN_MARKET_ENABLED, PLUGIN_RUNTIME_ENABLED } from "../releaseFlags";
import { barPluginPagesFrom, type BarPageRegistry, type BarPluginPage, type NativeBarPage } from "./barRegistry";

export function useBarPageRegistry(): BarPageRegistry {
  const { installed, enabled } = useNativePluginStates();
  const plugins = usePlugins();
  const loaded = usePluginsReady();
  return useMemo(() => {
    const native: NativeBarPage[] = [
      ...(installed.battery ? ["battery" as const] : []),
      ...(installed.offWorkCountdown ? ["offWorkCountdown" as const] : []),
      ...(installed.clockWeather ? ["forecast" as const, "worldClock" as const] : []),
    ];
    const nativePluginPages: BarPluginPage[] = PLUGIN_MARKET_ENABLED && installed.externalStorage
      ? [{
          page: "plugin:externalStorage",
          name: {
            "zh-CN": TRANSLATIONS["zh-CN"].externalStorage.title,
            en: TRANSLATIONS.en.externalStorage.title,
            es: TRANSLATIONS.es.externalStorage.title,
            ja: TRANSLATIONS.ja.externalStorage.title,
            ko: TRANSLATIONS.ko.externalStorage.title,
          },
          icon: "puzzle",
          enabled: enabled.externalStorage,
        }]
      : [];
    const pluginPages = PLUGIN_RUNTIME_ENABLED
      ? (loaded ? [...barPluginPagesFrom(plugins.registry.installed), ...nativePluginPages] : null)
      : (PLUGIN_MARKET_ENABLED ? nativePluginPages : null);
    return {
      native: PLUGIN_MARKET_ENABLED ? native : null,
      plugins: pluginPages,
      ready: !PLUGIN_RUNTIME_ENABLED || loaded,
      hasPluginMessages: PLUGIN_RUNTIME_ENABLED && Object.values(plugins.registry.installed)
        .some((plugin) => plugin.enabled && plugin.manifest.contributes.includes("notifications")),
    };
  }, [installed, enabled, plugins.registry, loaded]);
}
