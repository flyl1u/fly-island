import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { Bot, Inbox } from "lucide-react";
import type { BatteryPowerEstimate } from "../../features/battery/powerEstimate";
import type { BatterySnapshot } from "../../features/battery/snapshot";
import type { BatteryDisplayMode, BatteryReadoutStyle } from "../../features/battery/preferences";
import { BatteryStatusButton } from "../../features/battery/BatteryStatusButton";
import { AgentProviderIcon } from "../../features/agent-status/AgentProviderIcon";
import { BatteryAlertPopup } from "../../features/device-battery/BatteryAlertPopup";
import type { BatteryAlert } from "../../features/device-battery/lowBattery";
import type { QuotaAlert } from "../../features/agent-status/quotaAlerts";
import { QuotaAlertPopup } from "../../features/agent-status/QuotaAlertPopup";
import type { AgentSession } from "../../features/agent-status/session";
import type { AgentVisualState } from "../../features/agent-status/status";
import type { CollapsedItem, CollapsedSlot } from "../../features/appearance/types";
import type { MediaState } from "../../features/media/api";
import { CollapsedLyric } from "../../features/media/CollapsedLyric";
import type { LyricsSettings } from "../../features/media/lyrics/useLyrics";
import type { LyricLine } from "../../features/media/lyrics/lrc";
import { CollapsedMessageContent } from "../../features/messages/CollapsedMessageContent";
import { MessageSourceIcon } from "../../features/messages/MessageSourceIcon";
import { MessageNoticeReader } from "../../features/messages/MessageNoticeReader";
// After CollapsedMessageContent, matching the original stylesheet order.
import { MusicWaveButton } from "../../features/media/MusicWaveButton";
import { isOfficeSource, messagePreviewText, type MessagePreview, type MessageSource } from "../../features/messages/messagePreview";
import { openOfficeClient } from "../../features/messages/office-im/useOfficeIm";
import type { MailController } from "../../features/messages/mail/MailPanel";
import { MailOtpCode } from "../../features/messages/mail/MailOtpCode";
import type { QQNotificationsController } from "../../features/messages/qq-notifications/QQNotifications";
import type { WeChatRemindersController } from "../../features/messages/wechat/WeChatReminders";
import type { TelegramNotificationsController } from "../../features/messages/telegram/useTelegramNotifications";
import { CollapsedClock, CollapsedWeatherButton, RainAlertPopup, useClockWeather, useCurrentWeather, type RainAlert } from "../../features/weather";
import { CollapsedCenteredClock, useCenteredClock } from "../../features/centered-clock";
import { useTranslation } from "../../i18n";
import { TodoCountdown } from "../../features/todos/TodoCountdown";
import { CollapsedCountdown, useWorkCountdownSettings } from "../../features/off-work-countdown";
import { isCenteredClockPosition } from "../../features/appearance/collapsedLayout";
import { useUpdatePending } from "../../features/updater/useUpdatePending";
import { isTodoTimerEndingSoon, type TodoTimer } from "../../features/todos/timer";
import { CollapsedTodoContent, type TodoRotationDisplay } from "./CollapsedTodoContent";
import { TodoNotebookIcon } from "../../features/todos/icons/TodoNotebookIcon";
import type { TodoIconDisplay } from "../../features/todos/icons/todoIconSettings";
import { CollapsedPresence } from "./CollapsedPresence";
import type { IslandPage } from "./types";
import { useWindowDragGesture } from "./useWindowDragGesture";
import "./IslandCollapsedBar.css";

type IslandCollapsedBarProps = {
  qqMail: MailController;
  qqNotifications: QQNotificationsController;
  wechatReminders: WeChatRemindersController;
  telegram?: TelegramNotificationsController;
  preview: MessagePreview | null;
  /** The adaptive preview's reader (sender, then the whole text) in place of the bar, or null. */
  noticeReader?: { scrolls: boolean } | null;
  animateWidth: boolean;
  page: IslandPage;
  isExpanded: boolean;
  isTucked: boolean;
  positionLocked: boolean;
  showTitle: boolean;
  brandText: string | null;
  pendingText: string | null;
  showCollapsedText: boolean;
  collapsedLabel: string;
  collapsedTaskTitle: string | null;
  todoTimer?: TodoTimer | null;
  todoRotation?: TodoRotationDisplay | null;
  collapsedTodoCount: number | null;
  todoBadge?: TodoIconDisplay | null;
  /** Which of the agent, the lyric line and a todo the text shows (Settings → Appearance), if any. */
  collapsedItem: CollapsedItem | null;
  collapsedLyrics?: LyricLine[] | null;
  lyricPreviewText?: string;
  /** Where the text and each status icon sit, left to right (Settings → Appearance). */
  collapsedLayout: readonly CollapsedSlot[];
  battery?: BatterySnapshot | null;
  batteryEstimate?: BatteryPowerEstimate | null;
  batteryDisplay: BatteryDisplayMode;
  batteryReadoutStyle: BatteryReadoutStyle;
  collapsedOrder?: readonly CollapsedSlot[];
  /** The playing song's cover, or null when it is not shown. */
  collapsedCover: string | null;
  lyricsSettings: LyricsSettings & { lyricsOffsetMs: number };
  agentSession: AgentSession | null;
  /**
   * Agent sessions still working, shown where the tuck dot was; null while the AI Agent switch
   * is off, which keeps the tuck dot.
   */
  agentSessionCount: number | null;
  mediaState: MediaState;
  /** False while music is switched off, which hides the waveform button. */
  showMusic: boolean;
  /** Files on the shelf, or null when the count is not shown. */
  shelfCount: number | null;
  /** Claude's or Codex's usage reaching the alert level, or resetting; it takes the place of the text while shown. */
  quotaAlert?: QuotaAlert | null;
  batteryAlert?: BatteryAlert | null; rainAlert?: RainAlert | null;
  /** A todo round reaching its reminder before the end; it takes the place of the text while shown. */
  agentVisualState: AgentVisualState;
  onOpenPage: (page: IslandPage) => void;
  onOpenMessages: (source: MessageSource) => void;
  onPreviewViewed?: () => void;
  /** Quick translation line; it takes the place of the agent or todo text while shown. */
  onWindowDragStart: () => void;
  onTuck: () => void;
};

/** The collapsed island: agent pulse, todo or message summary, mail badge, music button and tuck handle. */
export function IslandCollapsedBar({
  qqMail,
  qqNotifications,
  wechatReminders,
  telegram,
  preview,
  noticeReader = null,
  animateWidth,
  page,
  isExpanded,
  isTucked,
  positionLocked,
  showTitle,
  brandText,
  pendingText,
  showCollapsedText,
  collapsedLabel,
  collapsedTaskTitle,
  todoTimer = null,
  todoRotation = null,
  collapsedTodoCount,
  todoBadge,
  collapsedItem,
  collapsedLyrics = null,
  lyricPreviewText,
  collapsedLayout,
  battery,
  batteryEstimate,
  batteryDisplay,
  batteryReadoutStyle,
  collapsedOrder = collapsedLayout,
  collapsedCover,
  lyricsSettings,
  agentSession,
  agentSessionCount,
  mediaState,
  showMusic,
  shelfCount,
  quotaAlert = null, batteryAlert = null, rainAlert = null,
  agentVisualState,
  onOpenPage,
  onOpenMessages, onPreviewViewed,
  onWindowDragStart,
  onTuck,
}: IslandCollapsedBarProps) {
  const t = useTranslation();
  const offWork = useWorkCountdownSettings();
  const clockWeather = useClockWeather();
  const centeredClock = useCenteredClock();
  const centeredClockVisible = centeredClock.installed && collapsedLayout.includes("centeredClock")
    && collapsedItem === "centeredClock" && !preview && !quotaAlert && !batteryAlert;
  const centerClock = isCenteredClockPosition(collapsedOrder);
  const clock = centeredClockVisible && <CollapsedCenteredClock className={centerClock ? "island__centered-clock" : ""}
    settings={centeredClock.settings} active={!isExpanded && !isTucked} />;
  const clockWeatherVisible = clockWeather.installed && clockWeather.settings.showClock
    && !(centeredClock.installed && collapsedLayout.includes("centeredClock") && (centeredClock.settings.showTime || centeredClock.settings.showDate));
  const weatherOn = clockWeather.installed && clockWeather.settings.showWeather && collapsedLayout.includes("weather");
  const weather = useCurrentWeather(weatherOn, clockWeather.settings.location);
  // A pending update shows a red dot even collapsed, so it is not missed.
  const updatePending = useUpdatePending();
  const { didDragRef, prepareWindowDrag, handleWindowDragMove, cancelWindowDrag } =
    useWindowDragGesture(isTucked || positionLocked, onWindowDragStart);
  const drag = { onPointerDown: prepareWindowDrag, onPointerMove: handleWindowDragMove, onPointerUp: cancelWindowDrag, onPointerCancel: cancelWindowDrag };
  const blankDrag = { ...drag, onPointerDown: (event: ReactPointerEvent<HTMLElement>) => { if (event.target === event.currentTarget) prepareWindowDrag(event); } };
  const isMusicPlaying = mediaState.playbackStatus === "playing";
  const pulseClassName = [
    "island__pulse",
    `island__pulse--agent-${agentVisualState}`,
  ].join(" ");
  const shownAgent = collapsedItem === "agent" ? agentSession : null;
  // Opens where the previewed message lives: the mail reader, or QQ / WeChat (else their page).
  const openPreview = (shown: MessagePreview) => {
    onPreviewViewed?.();
    const source = shown.source;
    if (source === "plugin") { onOpenMessages(source); return; }
    if (source === "telegram") {
      if (telegram && shown.telegramId) {
        void telegram.openNotice(shown.telegramId).then((opened) => {
          if (!opened) onOpenMessages(source);
        });
      }
      return;
    }
    if (isOfficeSource(source)) {
      void openOfficeClient(source).catch(() => onOpenMessages(source));
      return;
    }
    if (source === "qqMail" && qqMail.preview) {
      onOpenMessages("qqMail");
      void qqMail.readMail(qqMail.preview, qqMail.previewAccount);
      return;
    }
    const opening = source === "qq"
      ? qqNotifications.openQQ(shown.title)
      : wechatReminders.openWeChat(shown.wechatMessageId);
    void opening.then((opened) => {
      if (opened === false) onOpenMessages(source);
    });
  };

  const reader = Boolean(noticeReader && preview && !isExpanded && !isTucked);
  const contentKey = quotaAlert || batteryAlert || rainAlert ? "alert" : (showCollapsedText ? collapsedItem : null) ?? "idle";

  // The text and the status icons, placed in the order Settings → Appearance arranged.
  const slots: Record<CollapsedSlot, ReactNode> = {
    // The agent light opens the Agent page (or the message being previewed); the text reopens the last page.
    pulse: (
      <button
        className="island__agent-light"
        type="button"
        aria-label={preview ? t.messages.openPreview(messagePreviewText(preview, t.messages), t.messages.sourceLabels[preview.source]) : t.island.agentPage}
        {...drag}
        onClick={(event) => {
          if (event.detail !== 0 && didDragRef.current) return;
          event.stopPropagation();
          if (preview) openPreview(preview); else onOpenPage("agents");
        }}
      >
        <span className={pulseClassName} />
      </button>
    ),
    clock: clockWeatherVisible && <CollapsedClock active={!isExpanded && !isTucked} />,
    centeredClock: !centerClock && clock,
    offWorkCountdown: offWork.installed && offWork.settings.showCountdown && !preview && !quotaAlert && !batteryAlert
      && <CollapsedCountdown active={!isExpanded && !isTucked} onOpen={() => onOpenPage("offWorkCountdown")} />,
    todoIcon: todoBadge && !preview && !quotaAlert && !batteryAlert && (
      <button type="button" className="island__todo-icon"
        aria-label={todoBadge.count === 0 ? t.island.allTodosDone : t.island.pendingTodos(todoBadge.count)} onClick={() => onOpenPage("todo")}>
        <TodoNotebookIcon settings={todoBadge.settings} count={todoBadge.count} />
      </button>
    ),
    weather: weatherOn && weather && clockWeather.settings.location ? (
      <CollapsedWeatherButton location={clockWeather.settings.location} reading={weather}
        drag={{ onPointerDown: prepareWindowDrag, onPointerMove: handleWindowDragMove, onPointerUp: cancelWindowDrag, onPointerCancel: cancelWindowDrag }}
        wasDragged={() => didDragRef.current} onOpen={() => onOpenPage("forecast")} />
    ) : null,
    text: (
      <div className="island__text-slot">
        <button
          className="island__open-button"
          type="button"
          aria-label={preview
            ? t.messages.openPreview(messagePreviewText(preview, t.messages), t.messages.sourceLabels[preview.source])
            : t.messages.expand(todoBadge && collapsedTaskTitle && !quotaAlert && !batteryAlert && !rainAlert
              ? `${collapsedLabel} · ${t.island.pendingTodos(todoBadge.count)}` : collapsedLabel)}
          aria-expanded={preview ? undefined : isExpanded}
          aria-controls={preview ? undefined : "island-panel"}
          {...drag}
          onClick={(event) => {
            if (event.detail === 0 || !didDragRef.current) {
              if (preview) {
                openPreview(preview);
              } else {
                onOpenPage(rainAlert ? "forecast" : batteryAlert ? "plugin:device-battery" : page);
              }
            }
          }}
        >
          {updatePending && <span className="island-update-dot island-update-dot--inline" aria-hidden="true" />}
          <CollapsedMessageContent preview={preview} enabled={!isExpanded && !isTucked} contentKey={contentKey}>
            {quotaAlert ? (
              <QuotaAlertPopup alert={quotaAlert} />
            ) : batteryAlert ? <BatteryAlertPopup alert={batteryAlert} /> : rainAlert ? <RainAlertPopup alert={rainAlert} /> : <>
            {collapsedCover && showCollapsedText && <img className="collapsed-cover" src={collapsedCover} alt="" draggable={false} />}
            {showCollapsedText && brandText !== null && collapsedItem !== "centeredClock" && (
              <span className="island__brand">{brandText}</span>
            )}
            {showCollapsedText && shownAgent && (
              <span className="island__agent-session" key={`${shownAgent.label}:${shownAgent.title}`}>
                {showTitle && <span className="island__agent-session-separator">·</span>}
                {shownAgent.provider ? (
                  <AgentProviderIcon provider={shownAgent.provider} pluginId={shownAgent.pluginId} size={16} />
                ) : (
                  <Bot className="island__agent-session-bot" size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
                )}
                <span className="island__agent-session-title">{shownAgent.title}</span>
              </span>
            )}
            {showCollapsedText && collapsedItem === "lyrics" && (
              <CollapsedLyric mediaState={mediaState} lyricsSettings={lyricsSettings} lines={collapsedLyrics} active={!isExpanded && !isTucked} previewText={lyricPreviewText} />
            )}
            {showCollapsedText && collapsedItem === "todo" && collapsedTaskTitle && (todoTimer && !todoRotation ? (
              <span className={`island__active-task island__active-task--timed${isTodoTimerEndingSoon(todoTimer) ? " island__active-task--ending" : ""}`} key={collapsedTaskTitle}>
                {showTitle ? "· " : ""}
                <>
                  <span className="island__active-task-title">{collapsedTaskTitle}</span>
                  <span className="island__timer-pill">
                    {todoTimer.notified ? t.todo.timeUp : <TodoCountdown endsAt={todoTimer.endsAt} warning={isTodoTimerEndingSoon(todoTimer)} active={!isExpanded && !isTucked} />}
                  </span>
                </>
              </span>
            ) : <CollapsedTodoContent title={collapsedTaskTitle} prefix={showTitle ? "· " : ""} rotation={todoRotation} active={!isExpanded && !isTucked} />)}
            {showCollapsedText && collapsedItem === "todo" && !collapsedTaskTitle && collapsedTodoCount !== null && (
              <span className="island__todo-count">
                {showTitle && pendingText === null ? "· " : ""}
                {collapsedTodoCount === 0 ? t.island.allTodosDone : pendingText ?? t.island.pendingTodos(collapsedTodoCount)}
              </span>
            )}
            </>}
          </CollapsedMessageContent>
        </button>
        {!isExpanded && !isTucked && preview?.source === "qqMail" && preview.otpCode && <MailOtpCode
          key={preview.otpCode} code={preview.otpCode} copied={qqMail.copiedOtp === preview.otpCode} onCopy={(code) => { onPreviewViewed?.(); return qqMail.copyOtp(code); }} />}
      </div>
    ),
    mail: qqMail.preview !== null && (
      <button className="island-message-button island-message-button--compact qq-mail-badge" type="button" aria-label={t.messages.newMailLabel} onClick={() => onOpenMessages("qqMail")}>
        <MessageSourceIcon source="qqMail" size={16} />
        <span className="island-message-button__dot" aria-hidden="true" />
      </button>
      ),
    shelf: shelfCount !== null && shelfCount > 0 && (
      <button className="island-shelf-count" type="button" aria-label={t.island.shelfCount(shelfCount)} onClick={() => onOpenPage("shelf")}>
        <Inbox size={14} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        <span>{shelfCount}</span>
      </button>
      ),
    music: showMusic && (
      <MusicWaveButton
        isAvailable={mediaState.available || mediaState.audioActive}
        isPlaying={isMusicPlaying}
        active={!isExpanded && !isTucked}
        audioPeak={mediaState.audioPeak}
        volume={mediaState.volume}
        label={t.island.openMusic}
        onClick={() => onOpenPage("music")}
      />
      ),
    battery: battery && (
      <BatteryStatusButton
        snapshot={battery}
        estimate={batteryEstimate}
        displayMode={batteryDisplay}
        readoutStyle={batteryReadoutStyle}
        onOpen={() => onOpenPage("battery")}
      />
    ),
    agents: agentSessionCount === null ? (
      <button
        className="island__quiet-button"
        type="button"
        aria-label={t.island.collapseIsland}
        onClick={(event) => {
          event.stopPropagation();
          onTuck();
        }}
      />
      ) : agentSessionCount > 0 ? (
      <button
        className="island-agent-count"
        type="button"
        aria-label={t.agent.sessions.activeCount(agentSessionCount)}
        onClick={(event) => {
          event.stopPropagation();
          onOpenPage("agents");
        }}
      >
        {agentSessionCount}
      </button>
      ) : null,
  };

  const textIndex = collapsedOrder.indexOf("text");
  const leadingSlots = textIndex < 0 ? collapsedOrder : collapsedOrder.slice(0, textIndex);
  const trailingSlots = textIndex < 0 ? [] : collapsedOrder.slice(textIndex + 1);
  const renderStatus = (slot: CollapsedSlot) => slot !== "text" && (
    <CollapsedPresence key={slot} className="island__status-slot" animate={animateWidth}>{collapsedLayout.includes(slot) && slots[slot]}</CollapsedPresence>
  );

  return <>
    <div
      className={`island__collapsed${centerClock && centeredClockVisible ? " island__collapsed--centered-clock" : ""}`}
      data-under-notice={reader || undefined}
      aria-hidden={isExpanded || reader}
      inert={isExpanded || reader}
      {...blankDrag}
      onClick={(event) => {
        if ((event.detail === 0 || !didDragRef.current) && (event.target === event.currentTarget
          || (event.target instanceof HTMLElement && event.target.classList.contains("island__clock-side")))) onOpenPage(page);
      }}
    >
      <div className="island__clock-side" {...blankDrag}>{leadingSlots.map(renderStatus)}</div>
      <div className="island__clock-lane">{slots.text}{centerClock && clock}</div>
      <div className="island__clock-side island__clock-side--end" {...blankDrag}>{trailingSlots.map(renderStatus)}</div>
    </div>
    <CollapsedPresence className="island__collapsed island__collapsed--notice" animate={animateWidth}>
      {reader && preview && noticeReader && <MessageNoticeReader preview={preview} scrolls={noticeReader.scrolls} onOpen={() => openPreview(preview)}
        onRetry={qqMail.retryPreviewContent} drag={drag} />}
    </CollapsedPresence>
  </>;
}
