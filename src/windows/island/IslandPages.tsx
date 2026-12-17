import type { SessionRemoval } from "../../features/agent-status/useHiddenSessions";
import { lazy, Suspense, type ReactNode } from "react";
import { MessagesPanel } from "../../features/messages/Messages";
import type { useQQNotifications } from "../../features/messages/qq-notifications/QQNotifications";
import type { useWeChatReminders } from "../../features/messages/wechat/WeChatReminders";
import type { TelegramNotificationsController } from "../../features/messages/telegram/useTelegramNotifications";
import type { useMail } from "../../features/messages/mail/MailPanel";
import { TodoNotebook } from "../../features/todos/TodoNotebook";
import type { useTodos } from "../../features/todos/useTodos";
import { openSettingsWindow } from "../settings/api";
import { SettingsPanel } from "../settings/SettingsPanel";
import "../settings/IslandSettingsPage.css";
import { TranslationPanel } from "../../features/translation/TranslationPanel";
import type { BatteryPowerEstimate } from "../../features/battery/powerEstimate";
import type { BatteryHistory } from "../../features/battery/history";
import type { BatterySnapshot } from "../../features/battery/snapshot";
import { BatteryPanel } from "../../features/battery/BatteryPanel";
import { AgentSessionsPanel } from "../../features/agent-status/AgentSessionsPanel";
import type { AgentSessionSummary } from "../../features/agent-status/api";
import type { UnseenSessions } from "../../features/agent-status/useUnseenSessions";
import type { AgentUsages } from "../../features/agent-status/usage";
import type { IslandSettings } from "../../features/appearance/types";
import type { BarPageState } from "../../features/appearance/barPages";
import { ClipboardHistoryPanel } from "../../features/clipboard/ClipboardHistoryPanel";
import type { useClipboardHistory } from "../../features/clipboard/useClipboardHistory";
import { MusicPlayerPanel } from "../../features/media/MusicPlayerPanel";
import { ForecastPanel, WorldClockPanel } from "../../features/weather";
import type { WeatherForecast } from "../../features/weather";
import type { useMediaState } from "../../features/media/useMediaState";
import { FileShelfPanel } from "../../features/file-shelf/FileShelfPanel";
import { NotificationHistoryPanel } from "../../features/notification-capture/NotificationHistoryPanel";
import type { useFileShelf } from "../../features/file-shelf/useFileShelf";
import { getTodoScrollStartRows } from "./layout";
import { isPageEnabled, isPluginPage, pluginIdOfPage } from "./features";
import type { useIslandAgentAlerts } from "./useIslandAgentAlerts";
import type { useIslandFeatures } from "./useIslandFeatures";
import type { useIslandNavigation } from "./useIslandNavigation";
import type { useMessageView } from "./useMessageView";

const DeviceDashboard = lazy(() => import("../../features/device-battery/DeviceDashboard").then(({ DeviceDashboard }) => ({ default: DeviceDashboard })));
const WirelessBatteryDashboard = lazy(() => import("../../features/device-battery/WirelessBatteryDashboard").then(({ WirelessBatteryDashboard }) => ({ default: WirelessBatteryDashboard })));
const EyeCareIslandPanel = lazy(() => import("../../features/eye-care/EyeCareIslandPanel").then(({ EyeCareIslandPanel }) => ({ default: EyeCareIslandPanel })));
const ExternalStorageIslandPanel = lazy(() => import("../../features/external-storage/ExternalStorageIslandPanel").then(({ ExternalStorageIslandPanel }) => ({ default: ExternalStorageIslandPanel })));
const QuickLinksIslandPanel = lazy(() => import("../../features/quick-links/QuickLinksIslandPanel.tsx").then(({ QuickLinksIslandPanel }) => ({ default: QuickLinksIslandPanel })));
const OffWorkCountdownPanel = lazy(() => import("../../features/off-work-countdown/OffWorkCountdownPanel").then(({ OffWorkCountdownPanel }) => ({ default: OffWorkCountdownPanel })));
const PluginPanel = lazy(() => import("../../features/plugins/PluginPanel").then(({ PluginPanel }) => ({ default: PluginPanel })));

type MessageView = ReturnType<typeof useMessageView>;
type AgentAlerts = ReturnType<typeof useIslandAgentAlerts>;

type IslandPagesProps = {
  page: ReturnType<typeof useIslandNavigation>["page"];
  mode: ReturnType<typeof useIslandNavigation>["mode"];
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings | ((current: IslandSettings) => IslandSettings)) => void;
  /** Whether settings open in their own window (then this page is not used). */
  detachedSettings: boolean;
  onDetachedSettingsChange: (detached: boolean) => void;
  /** The height the open settings page needs (useSettingsPageHeight). */
  onSettingsHeight: (height: number) => void;
  features: ReturnType<typeof useIslandFeatures>["features"];
  barState: BarPageState;
  battery?: BatterySnapshot | null;
  batteryHistory: BatteryHistory;
  batteryEstimate: BatteryPowerEstimate | null;
  qqMail: ReturnType<typeof useMail>;
  qqNotifications: ReturnType<typeof useQQNotifications>;
  wechatReminders: ReturnType<typeof useWeChatReminders>;
  telegram: TelegramNotificationsController;
  messageSource: MessageView["messageSource"];
  openMessages: MessageView["openMessages"];
  media: ReturnType<typeof useMediaState>;
  clipboard: ReturnType<typeof useClipboardHistory>;
  agentSessions: AgentSessionSummary[];
  unseenAgentSessions: UnseenSessions;
  agentRemoval: SessionRemoval;
  alertedSession: AgentAlerts["alertedSession"];
  agentApprovals: AgentAlerts["approvals"];
  agentUsages: AgentUsages;
  /** The measured height of the visible Agent sessions and their group headings. */
  onAgentListHeight: (height: number | null) => void;
  fileShelf: ReturnType<typeof useFileShelf>;
  isShelfDropping: boolean;
  notebookProps: ReturnType<typeof useTodos>["notebookProps"];
  /** The 15-day outlook for the weather page, or null before the first answer. */
  forecast?: WeatherForecast | null;
};

/** The expanded island's page panels; the one for `page` shows. */
export function IslandPages({
  page,
  mode,
  settings,
  onSettingsChange,
  detachedSettings,
  onDetachedSettingsChange,
  onSettingsHeight,
  features,
  barState,
  battery,
  batteryHistory,
  batteryEstimate,
  qqMail,
  qqNotifications,
  wechatReminders,
  telegram,
  messageSource,
  openMessages,
  media,
  clipboard,
  agentSessions,
  unseenAgentSessions,
  agentRemoval,
  alertedSession,
  agentApprovals,
  agentUsages,
  onAgentListHeight,
  fileShelf,
  isShelfDropping,
  notebookProps,
  forecast = null,
}: IslandPagesProps): ReactNode {
  const {
    mediaState,
    isMediaTrackChanging,
    mediaCommandError,
    runMediaCommand,
    seekTo,
    calibrate,
    setVolume,
    setPlayMode,
  } = media;
  const {
    clipboardHistory,
    copyClipboardHistoryItem,
    toggleClipboardHistoryFavorite,
    updateClipboardHistoryItemNote,
    deleteClipboardHistoryItem,
    deleteClipboardHistoryItems,
  } = clipboard;
  return (
    <Suspense fallback={null}>
      {page === "history" && <NotificationHistoryPanel />}
      {page === "forecast" && <ForecastPanel forecast={forecast} />}
      {page === "worldClock" && <WorldClockPanel isOpen={mode === "expanded"} onOpenSettings={() => openSettingsWindow("clockWeather")} />}
      {page === "settings" && (
        <div className="island-settings">
          <SettingsPanel
            liveBarState={barState}
            settings={settings}
            onSettingsChange={onSettingsChange}
            qqNotifications={qqNotifications}
            wechatReminders={wechatReminders}
            detached={detachedSettings}
            onDetachedChange={onDetachedSettingsChange}
            onContentHeight={onSettingsHeight}
          />
        </div>
      )}
      {page === "qq" && (
        <div className="message-panel">
          <MessagesPanel isOpen={mode === "expanded"} qqMail={qqMail} qqNotifications={qqNotifications} wechatReminders={wechatReminders} telegram={telegram} source={messageSource} enabledSources={features} onSourceChange={openMessages} onOpenMailSettings={() => openSettingsWindow("mail")} />
        </div>
      )}
      {page === "music" && (
        <MusicPlayerPanel
          isOpen={mode === "expanded"}
          mediaState={mediaState}
          isTrackChanging={isMediaTrackChanging}
          commandError={mediaCommandError}
          onOpenSettings={() => openSettingsWindow("music")}
          onPlayPause={() => void runMediaCommand("media_play_pause")}
          onNext={() => void runMediaCommand("media_next")}
          onPrevious={() => void runMediaCommand("media_previous")}
          onSeek={(positionMs) => void seekTo(positionMs)}
          onCalibrate={calibrate}
          onSetVolume={setVolume}
          onSetPlayMode={(playMode) => void setPlayMode(playMode)}
          lyricsSettings={settings}
          pageStyle={settings.musicPageStyle}
          onTogglePageStyle={() => onSettingsChange((current) => ({
            ...current,
            musicPageStyle: current.musicPageStyle === "vinyl" ? "classic" : "vinyl",
          }))}
        />
      )}
      {page === "clipboard" && (
        <ClipboardHistoryPanel
          snapshot={clipboardHistory}
          hoverPreview={settings.clipboardHoverPreview}
          onCopyItem={copyClipboardHistoryItem}
          onToggleFavorite={(id) => void toggleClipboardHistoryFavorite(id)}
          onUpdateNote={updateClipboardHistoryItemNote}
          onDeleteItem={(id) => void deleteClipboardHistoryItem(id)}
          onDeleteItems={deleteClipboardHistoryItems}
        />
      )}
      {page === "agents" && <AgentSessionsPanel isOpen={mode === "expanded"} sessions={agentSessions} view={settings.agentSessionView} sort={settings.agentSessionSort} group={settings.agentSessionGroup} archiveMotion={settings.agentArchiveMotion} cardEffects={settings.agentCardEffects} hostDisplay={settings.agentHostDisplay} showElapsed={settings.agentShowElapsed} showModel={settings.agentShowModel} showActivity={settings.agentShowActivity} unseen={unseenAgentSessions} removal={agentRemoval} reveal={alertedSession} showUsage={settings.agentShowUsage} usages={agentUsages} approvals={agentApprovals} maxVisibleRows={settings.agentVisibleRows} onListHeightChange={onAgentListHeight} />}
      {page === "translation" && <TranslationPanel isOpen={mode === "expanded"} onOpenSettings={() => openSettingsWindow("translation")} />}
      {page === "battery" && battery && <BatteryPanel snapshot={battery} estimate={batteryEstimate} history={settings.batteryHistoryEnabled ? batteryHistory : null} />}
      {page === "shelf" && <FileShelfPanel shelf={fileShelf} isDropTarget={isShelfDropping} revealOnDoubleClick={settings.shelfDoubleClick === "reveal"} />}
      {page === "plugin:device-battery"
        ? mode === "expanded" && isPageEnabled(page, features) && <DeviceDashboard onOpenSettings={() => openSettingsWindow("devices")} />
        : page === "plugin:wireless-battery"
          ? mode === "expanded" && isPageEnabled(page, features) && <WirelessBatteryDashboard onOpenSettings={() => openSettingsWindow("plugin:wireless-battery")} />
        : page === "plugin:eye-care"
          ? isPageEnabled(page, features) && <EyeCareIslandPanel isOpen={mode === "expanded"} />
          : page === "plugin:externalStorage"
            ? isPageEnabled(page, features) && <ExternalStorageIslandPanel />
            : page === "plugin:quickLinks"
              ? mode === "expanded" && isPageEnabled(page, features) && <QuickLinksIslandPanel />
              : isPluginPage(page) && <PluginPanel key={page} pluginId={pluginIdOfPage(page)} />}
      {page === "offWorkCountdown" && <OffWorkCountdownPanel isOpen={mode === "expanded"} />}
      {page === "todo" && (
        <TodoNotebook
          {...notebookProps}
          enableTodoReorder={settings.enableTodoReorder}
          scrollStartRows={getTodoScrollStartRows(settings.maxPanelHeight)}
        />
      )}
    </Suspense>
  );
}
