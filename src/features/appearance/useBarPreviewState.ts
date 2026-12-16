import { useEffect, useState } from "react";
import { getNotebookBattery } from "../battery/api";
import { useBatterySnapshot } from "../battery/useBatterySnapshot";
import { useClipboardSettings } from "../clipboard/useClipboardSettings";
import { getFileShelf, listenFileShelfChanged } from "../file-shelf/api";
import { getCaptureConfig, listenCaptureChanged } from "../notification-capture/api";
import { useNativePlugins } from "../plugins";
import { useOfficeSources } from "../messages/office-im/useOfficeIm";
import { useTelegramWanted } from "../messages/telegram/useTelegramEnabled";
import { hasTranslationShortcut } from "../translation/storage";
import { useTranslationSettings } from "../translation/useTranslationSettings";
import type { BarPageState } from "./barPages";
import type { IslandSettings } from "./types";
import { useCollapsedWeatherEntry } from "./useCollapsedWeatherEntry";
import { useBarPageRegistry } from "./useBarPageRegistry";

const previewVisible = async () => !document.hidden;

/** The inline settings use the main window's observations; standalone settings read snapshots. */
export function useBarPreviewState(settings: IslandSettings, live?: BarPageState, messagesOn = false): BarPageState {
  const native = useNativePlugins();
  const registry = useBarPageRegistry();
  const office = useOfficeSources();
  const telegram = useTelegramWanted();
  const [translation] = useTranslationSettings();
  const [clipboard] = useClipboardSettings();
  const weather = useCollapsedWeatherEntry(settings, !live);
  const { snapshot: battery } = useBatterySnapshot({
    enabled: !live && native.battery, paused: false, includeDetails: false,
    observing: true, recordHistory: false, watchBar: settings.batteryHideWhenFullInBar,
  }, { read: getNotebookBattery, isVisible: previewVisible });
  const [shelfCount, setShelfCount] = useState(0);
  const [captureEnabled, setCaptureEnabled] = useState(false);

  const readShelf = !live && settings.shelfEnabled;
  useEffect(() => {
    if (!readShelf) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    const refresh = () => { void getFileShelf().then((shelf) => {
      if (!cancelled) setShelfCount(shelf.items.length);
    }).catch(() => {}); };
    refresh();
    window.addEventListener("focus", refresh);
    void listenFileShelfChanged(refresh).then((unlisten) => {
      if (cancelled) unlisten(); else stop = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; stop?.(); window.removeEventListener("focus", refresh); };
  }, [readShelf]);

  const standalone = !live;
  useEffect(() => {
    if (!standalone) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    const refresh = () => { void getCaptureConfig().then((config) => {
      if (!cancelled) setCaptureEnabled(config.enabled);
    }).catch(() => {}); };
    refresh();
    void listenCaptureChanged(refresh).then((unlisten) => {
      if (cancelled) unlisten(); else stop = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; stop?.(); };
  }, [standalone]);

  return live ?? {
    registry,
    available: {
      todo: settings.todoEnabled, music: settings.musicEnabled, clipboard: clipboard.enabled,
      shelf: settings.shelfEnabled, translation: settings.translationEnabled,
      battery: native.battery && battery !== null, offWorkCountdown: native.offWorkCountdown,
      history: captureEnabled, forecast: weather.available, worldClock: weather.worldClockAvailable,
      qq: messagesOn || settings.mailEnabled || telegram || Object.values(office).some(Boolean) || registry.hasPluginMessages,
      ...Object.fromEntries((registry.plugins ?? []).map((plugin) => [plugin.page, plugin.enabled])),
    },
    translationShortcutAvailable: hasTranslationShortcut(translation),
    shelfCount, battery, collapsedWeatherVisible: weather.visible, collapsedClockVisible: weather.clockVisible,
  };
}
