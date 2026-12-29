import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { IslandSettings } from "../../features/appearance/types";
import type { MessageView } from "../../features/messages/Messages";
import type { MailController } from "../../features/messages/mail/MailPanel";
import { useOfficeSources } from "../../features/messages/office-im/useOfficeIm";
import { getCaptureConfig, listenCaptureChanged } from "../../features/notification-capture/api";
import { useNativePlugins, usePlugins } from "../../features/plugins";
import { hasPending, useExternalStorage, useExternalStorageWatcher } from "../../features/external-storage";
import { quickLinksInTab } from "../../features/quick-links/quickLinks.ts";
import { useQuickLinkActiveTab, useQuickLinkEditorHeight, useQuickLinks, useQuickLinksEditing, useQuickLinkTabs } from "../../features/quick-links/useQuickLinks.ts";
import { useLocalDisk } from "../../features/local-disk";
import { getDiskTab, getDrivesExpanded, subscribeDiskTab, subscribeDrivesExpanded } from "../../features/local-disk/storage.ts";
import { PLUGIN_RUNTIME_ENABLED } from "../../features/releaseFlags.ts";
import { TRANSLATIONS } from "../../i18n";
import { islandPageFor, pluginPageId, pluginPagesFrom, resolveIslandPage, resolveMessageSource, type IslandFeatures, type PluginPageInfo } from "./features";
import type { IslandPage } from "./types";
import type { IslandModeReason } from "./diagnosticMode";

type IslandFeatureOptions = {
  settings: IslandSettings;
  clipboardEnabled: boolean;
  qqEnabled: boolean;
  wechatEnabled: boolean;
  telegramEnabled: boolean;
  qqMail: MailController;
  page: IslandPage;
  /** The Battery plugin is installed and this computer has a battery. */
  hasBattery: boolean;
  forecastEnabled: boolean;
  worldClockEnabled: boolean;
  messageSource: MessageView;
  setPage: (page: IslandPage) => void;
  setMessageSource: (source: MessageView) => void;
  openIslandPage: (page: IslandPage, reason?: IslandModeReason) => void;
};

/**
 * The modules switched on, and the island kept consistent with them: an open page or
 * message source that gets switched off moves to one still on, opening a page that is
 * off opens the first one on instead (or nothing when all are off), and switching mail
 * off pauses its sync until it is switched back on.
 */
export function useIslandFeatures({
  settings,
  clipboardEnabled,
  qqEnabled,
  wechatEnabled,
  telegramEnabled,
  qqMail,
  page,
  hasBattery,
  forecastEnabled,
  worldClockEnabled,
  messageSource,
  setPage,
  setMessageSource,
  openIslandPage,
}: IslandFeatureOptions) {
  const plugins = usePlugins();
  const nativePlugins = useNativePlugins();
  const externalEnabled = nativePlugins["externalStorage"] === true;
  useExternalStorageWatcher(externalEnabled);
  const external = useExternalStorage();
  const quickLinksEnabled = nativePlugins.quickLinks === true;
  // Disabled plugins stay completely inert: no quick-links storage reads or global listeners.
  const { links: quickLinks } = useQuickLinks(quickLinksEnabled);
  const quickLinkTabs = useQuickLinkTabs(quickLinksEnabled);
  const quickLinkActiveTab = useQuickLinkActiveTab(quickLinksEnabled);
  const quickLinksEditing = useQuickLinksEditing(quickLinksEnabled);
  const quickLinksEditorHeight = useQuickLinkEditorHeight(quickLinksEnabled);
  const quickLinksCount = useMemo(
    () => quickLinksInTab(quickLinks, quickLinkTabs, quickLinkActiveTab).length,
    [quickLinks, quickLinkTabs, quickLinkActiveTab],
  );
  const local = useLocalDisk();
  const diskTab = useSyncExternalStore(subscribeDiskTab, getDiskTab, getDiskTab);
  const localDiskFold = useSyncExternalStore(subscribeDrivesExpanded, getDrivesExpanded, getDrivesExpanded);
  const office = useOfficeSources();
  const [captureEnabled, setCaptureEnabled] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    const load = () => { void getCaptureConfig().then((c) => setCaptureEnabled(c.enabled)).catch(() => {}); };
    load();
    let cancelled = false;
    void listenCaptureChanged(load).then((unlisten) => {
      if (cancelled) unlisten();
      else off = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; off?.(); };
  }, []);
  const hasPluginMessages = Object.values(plugins.registry.installed).some((p) => p.enabled && p.manifest.contributes.includes("notifications"));
  const nativePluginPages = useMemo<PluginPageInfo[]>(() => {
    const pages: PluginPageInfo[] = [];
    if (externalEnabled) {
      const asking = hasPending(external);
      const showExternal = diskTab === "external";
      const externalBrowsing = external.browsingId !== null;
      const localBrowsing = local.browsingId !== null;
      const home = showExternal
        ? !asking && !externalBrowsing && external.devices.length > 0
        : !localBrowsing;
      pages.push({
        page: pluginPageId("externalStorage"),
        id: "externalStorage",
        // Straight from the shared translations, so the tab title cannot drift from
        // the page it opens (it used to be a second, hand-maintained pair of strings).
        name: {
          "zh-CN": TRANSLATIONS["zh-CN"].externalStorage.title,
          en: TRANSLATIONS.en.externalStorage.title,
          es: TRANSLATIONS.es.externalStorage.title,
          ja: TRANSLATIONS.ja.externalStorage.title,
          ko: TRANSLATIONS.ko.externalStorage.title,
        },
        icon: "puzzle",
        rows: showExternal
          ? externalBrowsing
            ? Math.min(external.preferences.maxRows, external.entries.length)
            : asking ? 3 : external.devices.length
          : localBrowsing
            ? Math.min(local.preferences.maxRows, local.entries.length)
            : Math.max(local.drives.length, 1),
        actions: (showExternal ? externalBrowsing : localBrowsing) ? 2 : 0,
        note: asking,
        snooze: external.snoozeOpen,
        home,
        icons: showExternal
          ? externalBrowsing && external.preferences.view === "icons"
          : localBrowsing && local.preferences.view === "icons",
        diskTab,
        localDiskFold,
        attention: asking,
        islandAlert: false,
      });
    }
    if (quickLinksEnabled) {
      pages.push({
        page: pluginPageId("quickLinks"),
        id: "quickLinks",
        name: {
          "zh-CN": TRANSLATIONS["zh-CN"].quickLinks.panelTitle,
          en: TRANSLATIONS.en.quickLinks.panelTitle,
          es: TRANSLATIONS.es.quickLinks.panelTitle,
          ja: TRANSLATIONS.ja.quickLinks.panelTitle,
          ko: TRANSLATIONS.ko.quickLinks.panelTitle,
        },
        icon: "puzzle",
        rows: quickLinksCount,
        actions: 0,
        note: false,
        editing: quickLinksEditing !== null,
        editorHeight: quickLinksEditorHeight ?? undefined,
        attention: false,
        islandAlert: false,
      });
    }
    return pages;
  }, [external, externalEnabled, local, diskTab, localDiskFold, quickLinksEnabled, quickLinksCount, quickLinksEditing, quickLinksEditorHeight]);
  const pluginPages = useMemo(
    () => [
      ...(PLUGIN_RUNTIME_ENABLED ? pluginPagesFrom(plugins.registry.installed, plugins.live) : []),
      ...nativePluginPages,
    ],
    [plugins, nativePluginPages],
  );
  const features = useMemo<IslandFeatures>(() => ({
    history: captureEnabled,
    plugin: hasPluginMessages,
    dingtalk: office.dingtalk,
    feishu: office.feishu,
    wecom: office.wecom,
    todo: settings.todoEnabled,
    music: settings.musicEnabled,
    clipboard: clipboardEnabled,
    shelf: settings.shelfEnabled,
    qq: qqEnabled,
    wechat: wechatEnabled,
    telegram: telegramEnabled,
    qqMail: settings.mailEnabled,
    agents: settings.agentStatusEnabled,
    translation: settings.translationEnabled && settings.translationTarget === "island",
    pluginPages,
    battery: hasBattery,
    offWorkCountdown: nativePlugins.offWorkCountdown,
    forecast: forecastEnabled,
    worldClock: worldClockEnabled,
  }), [clipboardEnabled, qqEnabled, settings.agentStatusEnabled, settings.mailEnabled, settings.musicEnabled, settings.shelfEnabled, settings.todoEnabled, settings.translationEnabled, settings.translationTarget, wechatEnabled, hasBattery, telegramEnabled, hasPluginMessages, pluginPages, office.dingtalk, office.feishu, office.wecom, nativePlugins.offWorkCountdown, forecastEnabled, worldClockEnabled, captureEnabled]);

  useEffect(() => {
    const next = islandPageFor(page, features, settings.clipboardDetached);
    if (next && next !== page) setPage(next);
    else if (!next && (page === "battery" || page === "forecast" || page === "worldClock")) setPage("settings");
  }, [features, page, setPage, settings.clipboardDetached]);

  useEffect(() => {
    const next = resolveMessageSource(messageSource, features);
    if (next !== messageSource) setMessageSource(next);
  }, [features, messageSource, setMessageSource]);

  // Switching mail off pauses every mailbox; switching it back on resumes them.
  // While mail is on, the panel's own receive switch is left to the user.
  const mailConfigured = qqMail.anyConfigured;
  const mailReceiving = qqMail.anyReceiving;
  const setMailReceiving = qqMail.setAllEnabled;
  const mailSwitch = settings.mailEnabled;
  const lastMailSwitchRef = useRef(mailSwitch);
  useEffect(() => {
    if (!mailConfigured) return;
    if (!mailSwitch && mailReceiving) {
      void setMailReceiving(false);
    } else if (mailSwitch && !lastMailSwitchRef.current && !mailReceiving) {
      void setMailReceiving(true);
    }
    lastMailSwitchRef.current = mailSwitch;
  }, [mailConfigured, mailReceiving, mailSwitch, setMailReceiving]);

  const openEnabledPage = useCallback((target: IslandPage, reason?: IslandModeReason) => {
    const next = resolveIslandPage(target, features);
    if (next) openIslandPage(next, reason);
  }, [features, openIslandPage]);

  return { features, openEnabledPage };
}
