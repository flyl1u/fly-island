import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { AppearanceSettingsPage } from "./AppearanceSettingsPage";
import { DEFAULT_SETTINGS_CATEGORY, settingsGroups, type SettingsCategory } from "./categories";
import { GeneralSettingsPage } from "./GeneralSettingsPage";
import { AgentSettingsPage } from "./AgentSettingsPage";
import { ClipboardSettingsPage } from "./ClipboardSettingsPage";
import { LayoutEditor } from "./LayoutEditor";
import { MusicSettingsPage } from "./MusicSettingsPage";
import { MessagesSettingsPage } from "./MessagesSettingsPage";
import { PluginsSettingsPage } from "./PluginsSettingsPage";
import { DeviceBatterySettings } from "../../features/device-battery/DeviceBatterySettings";
import { standalonePages } from "../../features/plugins/placement.ts";
import { usePlacedPlugins } from "../../features/plugins/usePlacedPlugins";
import { PluginPageGroups } from "./PluginSettingsGroup";
import { useAvailableCategory, useOpenPluginSettings } from "./usePluginPageNavigation";
import { ClockWeatherSettingsPage } from "./ClockWeatherSettingsPage";
import { CenteredClockSettingsPage } from "./CenteredClockSettingsPage";
import { WindowTopmostSettingsPage } from "./WindowTopmostSettingsPage";
import { ScreenshotPluginSettings } from "./ScreenshotPluginSettings";
import { OffWorkCountdownSettingsPage } from "./OffWorkCountdownSettingsPage";
import { ExternalStorageSettingsGroup } from "../../features/external-storage";
import { QuickLinksSettingsGroup } from "../../features/quick-links/QuickLinksSettingsGroup.tsx";
import { BatterySettings } from "../../features/battery/BatterySettings";
import { isPluginSettingsFocus, SETTINGS_FOCUS_STORAGE_KEY, takeFocusRequest } from "./storage";
import { useSettingsPanelPreview } from "./useSettingsPanelPreview";
import { appearancePreviewMode, featurePreviewMode } from "./appearancePreview";
import type { RequestPanelPreview } from "./panelPreview";
import { TodosSettingsPage } from "./TodosSettingsPage";
import { TranslationSettingsPage } from "./TranslationSettingsPage";
import { AboutSettingsPage } from "./AboutSettingsPage";
import { DEFAULT_SETTINGS, withAppearanceFrom } from "../../features/appearance/settings";
import { ResetAppearanceButton } from "../../features/appearance/ResetAppearanceButton";
import { withColorBackup } from "../../features/appearance/storage";
import type { IslandSettings } from "../../features/appearance/types";
import type { BarPageState } from "../../features/appearance/barPages";
import type { QQNotificationsController } from "../../features/messages/qq-notifications/QQNotifications";
import type { WeChatRemindersController } from "../../features/messages/wechat/WeChatReminders";
import { useSaveDirectorySetting } from "../../features/todos/useSaveDirectorySetting";
import { useLocale, useTranslation } from "../../i18n";
import { useCategoryTitle } from "./useCategoryTitle";
import { useSettingsSearch, type SettingsSearchTarget } from "./useSettingsSearch";
import { builtinToolAnchor, hookRepairTarget, pluginToolAnchor } from "./agentToolPlacement";

type PluginSettingsPageProps = {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings | ((current: IslandSettings) => IslandSettings)) => void;
  onPreview: RequestPanelPreview;
  liveBarState?: BarPageState;
};

/** Plugin pages with controls of their own; a packaged plugin's manifest settings follow below. */
const STANDALONE_SETTINGS_PAGES: Partial<Record<SettingsCategory, ComponentType<PluginSettingsPageProps>>> = {
  clockWeather: ClockWeatherSettingsPage,
  centeredClock: CenteredClockSettingsPage,
  screenshot: ScreenshotPluginSettings,
  "plugin:window-topmost": WindowTopmostSettingsPage,
  "plugin:offWorkCountdown": OffWorkCountdownSettingsPage,
  "plugin:externalStorage": () => <ExternalStorageSettingsGroup />,
  "plugin:quickLinks": () => <QuickLinksSettingsGroup />,
  devices: DeviceBatterySettings,
  battery: ({ settings, onSettingsChange, onPreview }) => <BatterySettings preferences={settings}
    onChange={(patch) => {
      onSettingsChange((current) => ({ ...current, ...patch }));
      onPreview(patch.batteryHideWhenFullInBar !== undefined ? "expanded" : patch.batteryHistoryEnabled === undefined ? "collapsed" : "batteryPanel");
    }} />,
};

/**
 * Every settings page with its sidebar. Shown as a page of the island or in the
 * standalone settings window; the host owns the settings and where they are saved.
 */
export function SettingsPanel({
  settings,
  onSettingsChange,
  qqNotifications,
  wechatReminders,
  detached,
  standalone = false,
  onDetachedChange,
  onContentHeight,
  liveBarState,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings | ((current: IslandSettings) => IslandSettings)) => void;
  qqNotifications: QQNotificationsController;
  wechatReminders: WeChatRemindersController;
  /** Whether settings open in their own window (General → Separate settings window). */
  detached: boolean;
  standalone?: boolean;
  onDetachedChange: (detached: boolean) => void;
  /** As a page of the island: told the height the open page needs, to size the island to it. */
  onContentHeight?: (height: number) => void;
  liveBarState?: BarPageState;
}) {
  const { locale, setLocale } = useLocale();
  const t = useTranslation();
  const setSettings = onSettingsChange;
  const onPreview = useSettingsPanelPreview(standalone);
  const updateFeatureSettings: PluginSettingsPageProps["onSettingsChange"] = (next) => {
    setSettings(next);
    if (typeof next === "function") return;
    const preview = featurePreviewMode(settings, next);
    if (preview) onPreview(preview);
  };
  const saveDirectory = useSaveDirectorySetting();
  const [category, setCategory] = useState<SettingsCategory>(DEFAULT_SETTINGS_CATEGORY);
  const [searchTarget, setSearchTarget] = useState<SettingsSearchTarget | null>(null);
  const placed = usePlacedPlugins();
  const categoryTitle = useCategoryTitle();
  const pluginPages = standalonePages(placed);
  const categoryList = useMemo(
    () => settingsGroups(pluginPages.map((plugin) => plugin.category as SettingsCategory)).flatMap((group) => group.categories),
    [pluginPages],
  );
  const revealSetting = useCallback((target: SettingsSearchTarget) => {
    setSearchTarget(target);
    setCategory(target.category);
  }, []);
  const openPluginSettings = useOpenPluginSettings(setCategory, revealSetting);

  const pageFor = (entry: SettingsCategory, indexing = false) => {
    const pluginPage = pluginPages.find((plugin) => plugin.category === entry);
    const CustomPage = STANDALONE_SETTINGS_PAGES[entry];
    return (
      <>
        {entry === "general" && (
          <GeneralSettingsPage
            locale={locale}
            settings={settings}
            detachedSettings={detached}
            onLocaleChange={setLocale}
            onSettingsChange={setSettings}
            onDetachedSettingsChange={onDetachedChange}
          />
        )}
        {entry === "appearance" && (
          <AppearanceSettingsPage settings={settings} onSettingsChange={setSettings} standalone={standalone} onPreview={onPreview} liveBarState={liveBarState}
            messagesOn={qqNotifications.snapshot.enabled || wechatReminders.snapshot.enabled} />
        )}
        {entry === "todos" && (
          <TodosSettingsPage
            settings={settings}
            saveDirectory={saveDirectory}
            onSettingsChange={updateFeatureSettings}
            onPreview={onPreview}
          />
        )}
        {entry === "messages" && (
          <MessagesSettingsPage settings={settings} qqNotifications={qqNotifications} wechatReminders={wechatReminders} onSettingsChange={updateFeatureSettings} />
        )}
        {entry === "translation" && <TranslationSettingsPage settings={settings} onSettingsChange={updateFeatureSettings} onPreview={onPreview} />}
        {entry === "clipboard" && <ClipboardSettingsPage settings={settings} onSettingsChange={updateFeatureSettings} />}
        {entry === "music" && <MusicSettingsPage settings={settings} onSettingsChange={updateFeatureSettings} standalone={standalone} />}
        {entry === "agents" && <AgentSettingsPage settings={settings} onSettingsChange={updateFeatureSettings}
          placed={placed} target={indexing ? null : searchTarget} indexing={indexing}
          onReveal={revealSetting} onOpenMarket={() => changeCategory("plugins")} />}
        {pluginPage && CustomPage && <CustomPage settings={settings} onSettingsChange={setSettings} onPreview={onPreview} liveBarState={liveBarState} />}
        {pluginPage && <PluginPageGroups page={pluginPage.category} />}
        {entry === "plugins" && <PluginsSettingsPage settings={settings} onSettingsChange={setSettings} onOpenSettings={openPluginSettings} />}
        {entry === "about" && <AboutSettingsPage />}
      </>
    );
  };

  // Live status changes do not invalidate the search index; installation and manifest changes do.
  const pluginRevision = JSON.stringify(placed.map((plugin) => [plugin.id, plugin.category, plugin.native,
    plugin.external?.manifest, plugin.external?.enabled]));
  const searchRevision = useMemo(() => ({ settings, pluginRevision }), [settings, pluginRevision]);
  const search = useSettingsSearch({
    renderPage: pageFor,
    categories: categoryList,
    titleFor: categoryTitle,
    revision: searchRevision,
    pageKeywords: { agents: [t.settings.agent.tools.legacySessions, t.settings.agent.tools.legacyConnect] },
    onOpen: revealSetting,
  });
  const clearSearch = search.clear;

  const changeCategory = useCallback((next: SettingsCategory) => {
    setSearchTarget(null);
    clearSearch();
    setCategory(next);
  }, [clearSearch]);

  const activeCategory = useAvailableCategory(category, placed, changeCategory);
  const highlightSaveDirectory = saveDirectory.highlight;

  // The island asks for the save path when an export has nowhere to go; it lives on the todos page.
  const focusSavePath = useCallback(() => {
    changeCategory("todos");
    highlightSaveDirectory();
  }, [changeCategory, highlightSaveDirectory]);
  // A part of the island (or the translation window) asked for one of the pages.
  const focusRequestedSection = useCallback(() => {
    const section = takeFocusRequest();
    if (section === "savePath") focusSavePath();
    if (section === "translation") changeCategory("translation");
    if (section === "music") changeCategory("music");
    if (section === "devices") changeCategory("devices");
    if (section === "clockWeather") changeCategory("clockWeather");
    if (section === "mail") changeCategory("messages");
    if (section === "updates") changeCategory("about");
    if (section === "plugins") changeCategory("plugins");
    if (section === "agents") changeCategory("agents");
    if (section === "agentConnect") {
      clearSearch();
      revealSetting({ category: "agents", kind: "row", title: t.settings.agent.tools.hooks,
        anchor: builtinToolAnchor(hookRepairTarget(settings)), rowAnchor: "hooks" });
    }
    if (section === "agentAlerts" || section === "sounds" || section === "agentApprovals") {
      clearSearch();
      revealSetting({ category: "agents", kind: "group", title: t.settings.agent.tools.alertsApproval, anchor: "ai:alerts" });
    }
    if (section === "shelf") {
      clearSearch();
      setSearchTarget({ category: "clipboard", kind: "group", title: t.settings.categories.shelf });
      setCategory("clipboard");
    }
    if (isPluginSettingsFocus(section)) {
      const tool = placed.find((plugin) => plugin.category === "agents" && plugin.id === section.slice("plugin:".length));
      if (tool) {
        clearSearch();
        revealSetting({ category: "agents", kind: "group", title: tool.id, anchor: pluginToolAnchor(tool) });
      } else changeCategory(section);
    }
  }, [changeCategory, clearSearch, focusSavePath, t.settings.categories.shelf, t.settings.agent.tools, revealSetting, placed, settings]);

  useEffect(() => {
    focusRequestedSection();
    const onRequest = (event: StorageEvent) => {
      if (event.key === SETTINGS_FOCUS_STORAGE_KEY && event.newValue !== null) focusRequestedSection();
    };
    window.addEventListener("storage", onRequest);
    return () => window.removeEventListener("storage", onRequest);
  }, [focusRequestedSection]);

  const resetAppearance = useCallback(() => {
    const next = withColorBackup(settings, withAppearanceFrom(settings, DEFAULT_SETTINGS));
    setSettings(next);
    if (next !== settings) onPreview(appearancePreviewMode(settings, next) ?? "collapsed");
  }, [settings, setSettings, onPreview]);

  return (
    <LayoutEditor
      key={activeCategory}
      category={activeCategory}
      onCategoryChange={changeCategory}
      onContentHeight={onContentHeight}
      titleAction={activeCategory === "appearance" && <ResetAppearanceButton onReset={resetAppearance} />}
      search={search}
      target={searchTarget}
    >
      {pageFor(activeCategory)}
    </LayoutEditor>
  );
}
