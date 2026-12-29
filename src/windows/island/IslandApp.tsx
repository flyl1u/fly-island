import { useMemo } from "react";
import { panelPreviewPage, previewCollapsedWidth } from "./panelPreviewPlan";
import { useIslandWindowTopmost } from "./useIslandWindowTopmost";
import { useIslandScreenshot } from "./useIslandScreenshot";
import { visibleCollapsedSlots } from "../../features/appearance/collapsedLayout";
import { useIslandPageBar } from "./useIslandPageBar";
// First: the message panels it loads bring CSS that must come before the page panels' and the shell's.
import { useLowBatteryAlert } from "../../features/device-battery/useLowBatteryAlert";
import { quotaAlertText } from "../../features/agent-status/QuotaAlertPopup";
import { collapsedMessageText } from "../../features/messages/messagePreview";
import { useIslandNotices } from "./useIslandNotices";
// The page panels; before IslandShell so their CSS keeps its place in the cascade.
import { IslandPages } from "./IslandPages";
import { useLocale, useTranslation } from "../../i18n";
import { useSettingsPresentation } from "../settings/useSettingsPresentation";
import { useSettingsNavigation } from "./useSettingsNavigation";
import { useIslandSettings } from "../../features/appearance/useIslandSettings";
import { useDocumentTheme } from "../../features/appearance/useDocumentTheme";
import { resolveSchemeColors } from "../../features/appearance/theme";
import { useClipboardHistory } from "../../features/clipboard/useClipboardHistory";
// Imported after the page panels so its CSS keeps its place in the cascade.
import { IslandShell } from "./IslandShell";
import { useMediaState } from "../../features/media/useMediaState";
import { useLyrics } from "../../features/media/lyrics/useLyrics";
import type { TodoItem } from "../../features/todos/types";
import { useIslandWindow } from "./useIslandWindow";
import { getExpandedIslandHeight } from "./expandedHeight";
import { getIslandStageStyle } from "./stageStyle";
import { shapedSettings } from "../../features/appearance/islandShape";
import { useCollapsedTodo } from "./useCollapsedTodo";
import { useCollapsedWidthMotion } from "./useCollapsedWidthMotion";
import { useMessageNotice } from "./useMessageNotice";
import { useGameMode } from "./useGameMode";
import { useMusicGrace } from "./useMusicGrace";
import { useIslandKeyboard } from "./useIslandKeyboard";
import { useHeaderWheelPages } from "./useHeaderWheelPages";
import { wheelPageOrder } from "./wheelPages";
import { useIslandFeatures } from "./useIslandFeatures";
import { useIslandBattery } from "./useIslandBattery";
import { useIslandAgentAlerts } from "./useIslandAgentAlerts";
import { useIslandAgents } from "./useIslandAgents";
import { useQuotaAlert } from "../../features/agent-status/useQuotaAlert";
import { useAgentIndicator } from "./useAgentIndicator";
import { usageLineCount } from "../../features/agent-status/usage";
import { useIslandNavigation } from "./useIslandNavigation";
import { useIslandTodos } from "./useIslandTodos";
import { useIslandTucking } from "./useIslandTucking";
import { breathesTuckedLine } from "./unseenMessages";
import { useIslandShelf } from "./useIslandShelf";
import { useIslandHover } from "./useIslandHover";
import { useIdleUpdateInstall } from "../../features/updater/useIdleUpdateInstall";
import { useIslandTranslation } from "./useIslandTranslation";
import { useMessageView } from "./useMessageView";
import { useSettingsPageHeight } from "./useSettingsPageHeight";
import { useIslandMemoryPressure } from "./useIslandMemoryPressure";
import { useIslandPickerOpen } from "../../lib/islandPicker";
import { usePluginAlerts } from "./usePluginAlerts";
import { useAutoLocate, useClockWeather, useForecast, useRainAlert, rainAlertText } from "../../features/weather";
import { useExternalStorageAlerts } from "./useExternalStorageAlerts";
import { TODO_DATE_PICKER_EXPANDED_ISLAND_HEIGHT } from "./layout";
// Must stay the last import: IslandApp.css overrides the feature styles above.
import "./IslandApp.css";

// Stands in for the todo list while todos are switched off, so the collapsed island shows none.
const NO_TODOS: TodoItem[] = [];

/**
 * The island window: puts the feature hooks together and hands their state to the shell and the
 * page panels. Each concern's wiring lives in its own use* hook next to this file; add new wiring
 * there rather than here, so parallel changes do not all meet in this file.
 */
export function IslandApp() {
  useIslandScreenshot();
  useIslandWindowTopmost();
  const t = useTranslation();
  const navigation = useIslandNavigation();
  const { mode, isTucked, page: currentPage, setPage, collapseIsland, revealIsland, minimizeToEdge, openIslandPage, toggleClipboardHistory } = navigation;
  const page = panelPreviewPage(navigation.previewMode) ?? currentPage;
  useIslandMemoryPressure(mode);
  const [settings, setSettings] = useIslandSettings();
  const detachedSettings = useSettingsPresentation();
  const { openSettings, changePresentation } = useSettingsNavigation(openIslandPage, setPage);
  const { settingsContentHeight, reportSettingsHeight } = useSettingsPageHeight();
  // Quiet while a full-screen app (usually a game) is in front, if game mode asks for it.
  const game = useGameMode(settings, { mode, isTucked, tuckSource: navigation.tuckSource, collapseIsland, tuckForGame: navigation.tuckForGame, revealIsland });
  const notices = useIslandNotices(settings, { mode, isTucked, quiet: game.quiet });
  useIdleUpdateInstall(mode === "collapsed", game.quiet);
  const { qqNotifications, wechatReminders, qqMail, telegram, preview: realPreview, hasMessagePreview, hasUnseenMessages, markMessagesSeen } = notices;
  // The output level shows only on the visible collapsed island (its waveform).
  const media = useMediaState(
    settings.musicEnabled,
    mode === "collapsed" && !isTucked && !settings.collapsedHidden.includes("music"),
    settings.musicWaveformPlayingOnly,
  );
  const { agentStatus, agentSessions, listedAgentSessions, activeAgentSessionCount, unseenAgentSessions, agentRemoval, agentSession, runningAgents, agentUsages, alertUsages, agentListHeight, setAgentListHeight } =
    useIslandAgents(settings);
  const quotaAlert = useQuotaAlert(alertUsages, settings.agentStatusEnabled ? settings.agentQuotaAlertPercent : 0, {
    quiet: game.quiet,
    canPopUp: !game.quiet && mode === "collapsed" && !isTucked,
  });
  const { todos, activeTodoId, activeTodoIds, timer, timers, todoPageMode, todoListHeight, notebookProps } = useIslandTodos({ settings, navigation, quiet: game.quiet });

  const battery = useIslandBattery(settings, mode, page, isTucked);
  // A paused song keeps its lyric line (frozen) on the collapsed island instead of leaving it blank.
  const songPlaying = settings.musicEnabled && media.mediaState.playbackStatus !== "unavailable" && Boolean(media.mediaState.title);
  const { lines: collapsedLyrics } = useLyrics(media.mediaState, settings, songPlaying);
  // "Stay out while music plays" follows the media session itself, not the lyric line.
  const musicHoldsIsland = useMusicGrace(settings.musicEnabled && media.mediaState.playbackStatus === "playing");
  const cover = settings.collapsedShowCover && songPlaying ? media.mediaState.thumbnail : null;
  const { agentVisualState, agentStatusLabel } = useAgentIndicator(agentStatus, settings, activeAgentSessionCount, agentSessions, t);

  const { messageSource, setMessageSource, openMessages } = useMessageView(qqMail.closeReader, openIslandPage);

  const clipboard = useClipboardHistory(toggleClipboardHistory);
  const { clipboardHistory } = clipboard;

  const clockWeather = useClockWeather();
  useAutoLocate(clockWeather.installed, clockWeather.settings, useLocale().locale);
  const forecastLocation = clockWeather.installed && clockWeather.settings.showWeather ? clockWeather.settings.location : null;
  const hasWorldClocks = clockWeather.installed && clockWeather.settings.worldClocks.length > 0;
  const { features, openEnabledPage } = useIslandFeatures({
    settings,
    clipboardEnabled: clipboardHistory.settings.enabled,
    qqEnabled: qqNotifications.snapshot.enabled,
    wechatEnabled: wechatReminders.snapshot.enabled,
    telegramEnabled: telegram.active,
    qqMail,
    page: currentPage,
    hasBattery: battery.snapshot !== null,
    forecastEnabled: forecastLocation !== null,
    worldClockEnabled: clockWeather.installed && (clockWeather.settings.showClock || hasWorldClocks),
    messageSource,
    setPage,
    setMessageSource,
    openIslandPage,
  });
  const batteryAlert = useLowBatteryAlert(
    features.pluginPages?.some((entry) => entry.id === "device-battery") ?? false,
    mode === "collapsed" && !isTucked && !game.quiet && !hasMessagePreview && quotaAlert === null,
  );
  const forecast = useForecast((mode === "expanded" && page === "forecast") || clockWeather.settings.rainAlerts, forecastLocation);
  const rainAlert = useRainAlert(
    clockWeather.settings.rainAlerts ? forecast : null,
    forecastLocation,
    mode === "collapsed" && !isTucked && !game.quiet && !hasMessagePreview && !quotaAlert && !batteryAlert,
  );
  // Eye Care's break time opens the island when the screen time is up and keeps it open.
  usePluginAlerts(features, openIslandPage, collapseIsland, game.quiet);
  useExternalStorageAlerts(features, game.quiet, mode, page, openIslandPage);
  const collapsed = mode === "collapsed" && !isTucked;
  const previewAllowed = !game.quiet && !hasMessagePreview && !quotaAlert && !batteryAlert && !rainAlert;
  const lyricsPreview = previewAllowed && navigation.previewMode === "lyrics" && settings.musicEnabled;
  const todoIconPreview = previewAllowed && navigation.previewMode === "todoIcon";
  const widthPreview = previewAllowed ? previewCollapsedWidth(navigation.previewRequest, settings) : undefined;
  const preview = realPreview ?? (previewAllowed && navigation.previewMode === "message" ? {
    source: "plugin" as const, title: t.settings.messageSources.previewSampleTitle,
    body: t.settings.messageSources.previewSampleBody, receivedAt: 0,
  } : null);
  const { collapsedTaskTitle, collapsedTodoCount, todoBadge, collapsedItem, peekedAgent, switchCollapsedItem, collapsedIslandWidth: collapsedWidthTarget, statusFit, idleDisplay, todoRotation, collapsedTimer } =
    useCollapsedTodo(
      settings.todoEnabled ? todos : NO_TODOS,
      settings.todoEnabled ? activeTodoId : null,
      settings.todoEnabled ? settings : { ...settings, showIdleTodoCount: false },
      !collapsed || !settings.showCollapsedText || hasMessagePreview,
      agentSession?.title ?? null,
      { lyricsPlaying: songPlaying, lyricsAvailable: Boolean(media.mediaState.smtcLyricTrackTitle || collapsedLyrics?.some((line) => line.text.trim())), lyricsPreview, todoIconPreview, widthPreview,
        centeredClockPreview: previewAllowed && navigation.previewMode === "centeredClock",
        agentActive: activeAgentSessionCount > 0 || agentVisualState === "running" || Boolean(agentStatus.others?.some((agent) => agent.phase === "running")),
        runningAgents, agentPeekAllowed: collapsed && !hasMessagePreview,
        coverWanted: Boolean(cover), timer: settings.todoEnabled ? timer : null,
        activeIds: settings.todoEnabled ? activeTodoIds : [], timers: settings.todoEnabled ? timers : [],
        // The extra is the source icon and the spacing round the sender's dot, or the code's button.
        notice: collapsed && preview ? { text: collapsedMessageText(preview, t.messages), extraWidth: preview.otpCode ? 140 : 30 } : null,
        alertText: quotaAlert ? quotaAlertText(quotaAlert, t.agent.quota) : batteryAlert ? t.deviceBattery.lowAlert(batteryAlert.name, batteryAlert.percent) : rainAlert ? rainAlertText(rainAlert, t.forecast, t.settings.plugins.clockWeather.conditions) : null },
    );
  const collapsedCover = collapsedItem === "lyrics" ? cover : null;
  const notice = useMessageNotice(preview, settings, { mode, isTucked, quiet: game.quiet, collapsedIslandWidth: collapsedWidthTarget });
  const liveWidth = lyricsPreview || widthPreview !== undefined;
  const widthMotion = useCollapsedWidthMotion(notice.size?.width ?? collapsedWidthTarget, collapsed, liveWidth);
  const collapsedIslandWidth = widthMotion.width;
  const nativeHoverRef = useIslandTucking({
    settings,
    navigation,
    hasMessagePreview, onHoverEnter: markMessagesSeen,
    activity: { agentVisualState, activeAgentSessionCount, collapsedItem, songPlaying: musicHoldsIsland, activeTodoId, timer, hasUnseenMessages },
    gameHolds: game.quiet || game.tuck,
    browserOnIslandMonitor: game.browserOnIslandMonitor,
  });
  const { alertedSession, approvals: agentApprovals, agentCardHeight } = useIslandAgentAlerts({
    sessions: agentSessions,
    unseen: unseenAgentSessions.keys,
    settings,
    enabled: features.agents && !game.quiet,
    mode,
    page,
    openIslandPage,
    collapseIsland,
  });
  const { fileShelf, isShelfDropping } = useIslandShelf(settings, navigation);
  const pickerOpen = useIslandPickerOpen();
  // The plugin page open, if any: its page fits the entries and buttons the plugin reports.
  const pluginPage = features.pluginPages?.find((info) => info.page === page);
  const expandedIslandHeight = Math.max(pickerOpen && page === "todo" ? TODO_DATE_PICKER_EXPANDED_ISLAND_HEIGHT : 0, getExpandedIslandHeight({
    page,
    todoPageMode,
    todos,
    todoListHeight,
    hasMediaCommandError: Boolean(media.mediaCommandError),
    messageSource,
    isReadingMail: qqMail.wantsTallPanel,
    maxPanelHeight: settings.maxPanelHeight,
    clipboardVisibleRows: settings.clipboardVisibleRows,
    todoVisibleRows: settings.todoVisibleRows,
    agentVisibleRows: settings.agentVisibleRows,
    agentSessionCount: listedAgentSessions.length,
    agentSessions: listedAgentSessions,
    agentSessionView: settings.agentSessionView,
    agentSessionSort: settings.agentSessionSort,
    agentSessionGroup: settings.agentSessionGroup,
    agentShowActivity: settings.agentShowActivity,
    agentListHeight,
    fontScale: settings.islandFontPercent / 100,
    agentUsageLines: settings.agentShowUsage ? usageLineCount(agentUsages) : 0,
    agentAlertRowHeight: agentCardHeight,
    settingsContentHeight,
    shelfItems: fileShelf.items.length,
    pluginPanel: pluginPage
      ? { rows: pluginPage.rows, actions: pluginPage.actions, note: pluginPage.note, snooze: pluginPage.snooze, home: pluginPage.home, icons: pluginPage.icons, editing: pluginPage.editing, editorHeight: pluginPage.editorHeight, diskTab: pluginPage.diskTab, localDiskFold: pluginPage.localDiskFold }
      : undefined,
    showBatteryHistory: settings.batteryHistoryEnabled,
    vinylMusic: settings.musicPageStyle === "vinyl" && Boolean(media.mediaState.title),
    forecastDays: page === "forecast" ? forecast?.daily.length ?? 0 : 0,
    worldClockCount: page === "worldClock" ? clockWeather.settings.worldClocks.length : 0,
  }));
  const scheme = useDocumentTheme(settings);
  const colors = useMemo(() => resolveSchemeColors(settings, scheme), [settings, scheme]);
  const stageStyle = useMemo(
    () => getIslandStageStyle(shapedSettings(settings), colors, collapsedIslandWidth, expandedIslandHeight, notice.size?.height),
    [collapsedIslandWidth, colors, expandedIslandHeight, settings, notice.size?.height],
  );
  const {
    isPositionDetached,
    nativeGlassState,
    minimizeIsland,
    startIslandDrag,
    resetIslandPosition,
  } = useIslandWindow({
    mode,
    isTucked,
    settings,
    setSettings,
    expandedIslandHeight,
    collapsedIslandWidth: widthMotion.hitWidth,
    notice: { ...notice.nativeNotice, width: notice.nativeNotice.width === null ? null : widthMotion.hitWidth },
    onCollapse: collapseIsland,
    nativeHoverRef,
  });

  const tuckedHover = useIslandHover({
    settings,
    navigation,
    quiet: game.quiet,
    browserOnIslandMonitor: game.browserOnIslandMonitor,
    hasMessagePreview,
    hasAlert: Boolean(quotaAlert || batteryAlert || rainAlert),
    namesAgent: settings.showCollapsedText && collapsedItem === "agent" && !quotaAlert && !batteryAlert,
    openEnabledPage,
  });

  useIslandKeyboard(
    clipboardHistory.settings.enabled && clipboardHistory.settings.shortcutEnabled,
    clipboardHistory.settings.shortcut,
    toggleClipboardHistory,
    collapseIsland,
  );

  const { openTranslator, shortcutAvailable } = useIslandTranslation(settings.translationEnabled, features.translation, mode, page, openIslandPage, collapseIsland);
  const pageBar = useIslandPageBar(settings, setSettings, features, {
    translationShortcutAvailable: shortcutAvailable,
    shelfCount: fileShelf.items.length, battery: battery.snapshot, collapsedWeatherVisible: statusFit.weather, collapsedClockVisible: statusFit.clock,
    worldClockBarAvailable: hasWorldClocks || (clockWeather.installed && clockWeather.settings.showClock && settings.worldClockShowInBar),
    activePage: mode === "expanded" ? page : undefined,
  });
  useHeaderWheelPages({
    enabled: settings.headerWheelPages, mode, page, onPageChange: setPage,
    pages: wheelPageOrder([...pageBar.bar, ...pageBar.drawer], features, settings.clipboardDetached),
  });

  return (
    <main className={`stage stage--font-${settings.fontFamily}`} data-tone={colors.tone} data-live-width={liveWidth || undefined} style={stageStyle}>
      <IslandShell
        qqMail={qqMail}
        qqNotifications={qqNotifications}
        wechatReminders={wechatReminders}
        telegram={telegram}
        onOpenMessages={openMessages}
        onPreviewViewed={markMessagesSeen}
        preview={preview}
        notice={notice.size}
        mode={mode}
        page={page}
        expandedHeight={expandedIslandHeight}
        material={settings.material}
        nativeGlassState={nativeGlassState}
        isTucked={isTucked}
        breatheTuckedLine={breathesTuckedLine(settings, isTucked, hasUnseenMessages, game.quiet || game.tuck)}
        tuckStyle={settings.tuckStyle}
        topEdgeShoulders={settings.topEdgeShoulders}
        islandCornerShape={settings.islandCornerShape}
        positionLocked={settings.positionLocked}
        expandedCtrlDrag={settings.expandedCtrlDrag}
        isDetached={isPositionDetached || settings.marginY > 0}
        islandShape={settings.islandShape}
        showTitle={settings.showTitle}
        widthMoving={widthMotion.enabled}
        brandText={idleDisplay.brand}
        pendingText={idleDisplay.pending}
        showCollapsedText={settings.showCollapsedText || lyricsPreview}
        collapsedTaskTitle={collapsedTaskTitle}
        todoRotation={todoRotation}
        todoTimer={settings.todoEnabled ? collapsedTimer : null}
        collapsedTodoCount={collapsedTodoCount}
        todoBadge={todoBadge}
        collapsedItem={collapsedItem}
        onSwitchCollapsedItem={todoIconPreview ? undefined : switchCollapsedItem}
        collapsedLyrics={collapsedLyrics}
        lyricsPreview={lyricsPreview}
        collapsedOrder={settings.collapsedLayout}
        collapsedLayout={visibleCollapsedSlots(settings.collapsedLayout, [...settings.collapsedHidden.filter((slot) => !todoIconPreview || slot !== "todoIcon"),
          ...(media.showWaveform ? [] : ["music" as const]),
          ...(statusFit.clock ? [] : ["clock" as const]), ...(statusFit.weather ? [] : ["weather" as const])])}
        showSecondaryClock={statusFit.secondaryClock}
        battery={battery.collapsedSnapshot}
        batteryEstimate={battery.estimate}
        batteryDisplay={settings.batteryDisplayMode}
        batteryReadoutStyle={settings.batteryReadoutStyle}
        collapsedCover={collapsedCover}
        lyricsSettings={settings}
        pageBar={pageBar}
        pageButtonStyle={settings.pageButtonStyle}
        agentSession={peekedAgent ?? agentSession}
        activeAgentSessionCount={activeAgentSessionCount}
        mediaState={media.mediaState}
        agentVisualState={agentVisualState}
        agentStatusLabel={agentStatusLabel}
        features={features}
        shelfCount={settings.shelfEnabled && settings.shelfShowCount ? fileShelf.items.length : null}
        quotaAlert={quotaAlert}
        batteryAlert={batteryAlert}
        rainAlert={rainAlert}
        onOpenPage={openEnabledPage}
        onWindowDragStart={startIslandDrag}
        onCollapse={collapseIsland}
        onResetPosition={resetIslandPosition}
        minimizesToTray={settings.minimizeAction === "tray"}
        onMinimize={settings.minimizeAction === "tray" ? minimizeIsland : minimizeToEdge}
        onOpenTranslator={settings.translationEnabled ? openTranslator : null}
        onOpenSettings={openSettings}
        onContextTuck={minimizeToEdge}
        onReveal={tuckedHover.hoverTucked}
        clickTuckedToOpen={game.browserOnIslandMonitor && settings.browserAutoTuckClickToOpen}
        onClickTucked={tuckedHover.clickTucked}
        onPageChange={(target) => target === "clipboard" && settings.clipboardDetached ? openEnabledPage(target) : setPage(target)}
      >
        <IslandPages
          page={page}
          mode={mode}
          settings={settings}
          onSettingsChange={setSettings}
          detachedSettings={detachedSettings}
          onDetachedSettingsChange={(value) => void changePresentation(value)}
          onSettingsHeight={reportSettingsHeight}
          features={features} barState={pageBar.state}
          battery={battery.snapshot}
          batteryHistory={battery.history}
          batteryEstimate={battery.estimate}
          qqMail={qqMail}
          qqNotifications={qqNotifications}
          wechatReminders={wechatReminders}
          telegram={telegram}
          messageSource={messageSource}
          openMessages={openMessages}
          media={media}
          clipboard={clipboard}
          agentSessions={listedAgentSessions}
          unseenAgentSessions={unseenAgentSessions}
          agentRemoval={agentRemoval}
          alertedSession={alertedSession}
          agentApprovals={agentApprovals}
          agentUsages={agentUsages}
          onAgentListHeight={setAgentListHeight}
          fileShelf={fileShelf}
          isShelfDropping={isShelfDropping}
          notebookProps={notebookProps}
          forecast={forecast}
        />
      </IslandShell>
    </main>
  );
}
