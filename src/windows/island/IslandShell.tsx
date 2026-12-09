import { rightClickTucks } from "./tuckRules";
import { shoulderedShapeCss } from "../../features/appearance/cornerShape";
import { isGlass } from "../../features/appearance/settings";
import { useRef, type CSSProperties, type ReactNode, type TransitionEvent } from "react";
import type { AgentSession } from "../../features/agent-status/session";
import type { BatteryAlert } from "../../features/device-battery/lowBattery";
import type { QuotaAlert } from "../../features/agent-status/quotaAlerts";
import type { RainAlert } from "../../features/weather";
import type { AgentVisualState } from "../../features/agent-status/status";
import type { CollapsedItem, CollapsedSlot, IslandCornerShape, IslandShape, Material, PageButtonStyle, PageDot, TuckStyle } from "../../features/appearance/types";
import type { MediaState } from "../../features/media/api";
import type { MessagePreview, MessageSource } from "../../features/messages/messagePreview";
import type { MailController } from "../../features/messages/mail/MailPanel";
import type { QQNotificationsController } from "../../features/messages/qq-notifications/QQNotifications";
import type { WeChatRemindersController } from "../../features/messages/wechat/WeChatReminders";
import type { TelegramNotificationsController } from "../../features/messages/telegram/useTelegramNotifications";
import { useTranslation } from "../../i18n";
import type { IslandFeatures } from "./features";
import { isPluginPage } from "./features";
import { IslandCollapsedBar } from "./IslandCollapsedBar";
import type { BatteryPowerEstimate } from "../../features/battery/powerEstimate";
import type { BatterySnapshot } from "../../features/battery/snapshot";
import type { BatteryDisplayMode, BatteryReadoutStyle } from "../../features/battery/preferences";
import { IslandHeader } from "./IslandHeader";
import type { IslandDragSource, IslandMode, IslandPage, NativeGlassState } from "./types";
import { useWindowDragGesture } from "./useWindowDragGesture";
import { useIslandPreparing } from "./useIslandPreparing";
import { useMotionLayer } from "./useMotionLayer";
import { useCollapsedWheelSwitch } from "./useCollapsedWheelSwitch";
import { usePageFadeIn } from "./usePageFadeIn";
import type { LyricsSettings } from "../../features/media/lyrics/useLyrics";
import type { TodoTimer } from "../../features/todos/timer";
import type { TodoRotationDisplay } from "./CollapsedTodoContent";
import type { TodoIconDisplay } from "../../features/todos/icons/todoIconSettings";
import type { NoticeSize } from "./noticeLayout";
import "./IslandShell.css";
import "./IslandPageText.css";
import "./IslandGlass.css";
import "./IslandTuckStyle.css";
import { useTuckMorph } from "./useTuckMorph";
import { usePendingOfficeSource } from "../../features/messages/office-im/useOfficeIm";

type IslandShellProps = {
  qqMail: MailController;
  qqNotifications: QQNotificationsController;
  wechatReminders: WeChatRemindersController;
  telegram?: TelegramNotificationsController;
  onOpenMessages: (source: MessageSource) => void;
  onPreviewViewed?: () => void;
  /** The newest message preview to show on the collapsed island (useIslandNotices), or null. */
  preview: MessagePreview | null;
  /** The size the adaptive preview grew the island to (useMessageNotice), or null. */
  notice: NoticeSize | null;
  mode: IslandMode;
  page: IslandPage;
  /** The open page's height (unscaled); a change resizes the shape around the panel. */
  expandedHeight: number;
  material: Material;
  nativeGlassState: NativeGlassState;
  isTucked: boolean;
  breatheTuckedLine?: boolean;
  /** How the island looks while tucked: its own rim (edge), a short line, or nothing. */
  tuckStyle: TuckStyle;
  topEdgeShoulders: boolean;
  positionLocked: boolean;
  expandedCtrlDrag: boolean;
  /** Moved away from its default place by a drag or the margin; a capsule floats without that. */
  isDetached: boolean;
  islandShape?: IslandShape;
  islandCornerShape?: IslandCornerShape;
  showTitle: boolean;
  /** The collapsed width changed while collapsed: the shape glides to it (IslandShell.css). */
  widthMoving?: boolean;
  brandText: string | null;
  /** Replaces the "N todos left" line, or null to show the count. */
  pendingText: string | null;
  showCollapsedText: boolean;
  collapsedTaskTitle: string | null;
  todoTimer?: TodoTimer | null;
  todoRotation?: TodoRotationDisplay | null;
  collapsedTodoCount: number | null;
  todoBadge?: TodoIconDisplay | null;
  /** Which of the agent, the lyric line and a todo the collapsed island's text shows, if any. */
  collapsedItem: CollapsedItem | null;
  /** Scrolling over the collapsed island: the next (1) or previous (-1) item for its text. */
  onSwitchCollapsedItem?: (direction: 1 | -1) => void;
  collapsedLyrics?: import("../../features/media/lyrics/lrc").LyricLine[] | null;
  lyricsPreview?: boolean;
  collapsedLayout: readonly CollapsedSlot[];
  battery?: BatterySnapshot | null;
  batteryEstimate?: BatteryPowerEstimate | null;
  batteryDisplay: BatteryDisplayMode;
  batteryReadoutStyle: BatteryReadoutStyle;
  collapsedOrder?: readonly CollapsedSlot[];
  /** The playing song's cover for the collapsed island, or null when it is not shown. */
  collapsedCover: string | null;
  /** Where the collapsed island's lyric line comes from. */
  lyricsSettings: LyricsSettings & { lyricsOffsetMs: number };
  /** Order of the header's page dots, and saving a new one after a drag. */
  pageOrder: PageDot[];
  pageButtonStyle: PageButtonStyle;
  onPageOrderChange: (order: PageDot[]) => void;
  /** Running agent session shown in place of the todo, or null. */
  agentSession: AgentSession | null;
  /** Agent sessions still working, shown in place of the tuck dot while the AI Agent switch is on. */
  activeAgentSessionCount: number;
  mediaState: MediaState;
  agentVisualState: AgentVisualState;
  agentStatusLabel: string;
  /** Modules switched on; the header and collapsed bar hide the rest. */
  features: IslandFeatures;
  /** Files on the shelf for the collapsed bar, or null when it does not show them. */
  shelfCount: number | null;
  /** Claude's or Codex's usage reaching the alert level, or resetting. */
  quotaAlert?: QuotaAlert | null;
  batteryAlert?: BatteryAlert | null; rainAlert?: RainAlert | null;
  onOpenPage: (page: IslandPage) => void;
  onWindowDragStart: (source?: IslandDragSource) => void;
  onCollapse: () => void;
  onResetPosition: () => void;
  minimizesToTray: boolean;
  onMinimize: () => void;
  /** Null while translation is switched off, which hides its button. */
  onOpenTranslator: (() => void) | null;
  /** One line from the selection shortcut, shown on the collapsed island, or null. */
  onOpenSettings: () => void;
  onTuck: () => void;
  /** Right click on the collapsed island: tucks it to the edge like the minus button (tuckRules.ts). */
  onContextTuck: () => void;
  onReveal: () => void;
  clickTuckedToOpen?: boolean;
  onClickTucked?: () => void;
  onPageChange: (page: IslandPage) => void;
  children: ReactNode;
};

function updateShoulderMotion(event: TransitionEvent<HTMLDivElement>) {
  const surface = event.currentTarget;
  if (event.target !== surface || event.propertyName !== "--island-shoulder-length") return;
  const moving = event.type === "transitionrun" || surface.getAnimations().some((animation) =>
    animation instanceof CSSTransition && animation.transitionProperty === event.propertyName && animation.playState === "running",
  );
  surface.toggleAttribute("data-shoulder-moving", moving);
}

export function IslandShell({
  qqMail,
  qqNotifications,
  wechatReminders,
  telegram,
  onOpenMessages, onPreviewViewed,
  preview,
  notice,
  mode,
  page,
  expandedHeight,
  material,
  nativeGlassState,
  isTucked, breatheTuckedLine = false,
  tuckStyle,
  topEdgeShoulders,
  positionLocked,
  expandedCtrlDrag,
  isDetached,
  islandShape = "notch",
  islandCornerShape = "squircle",
  showTitle,
  widthMoving = false,
  brandText,
  pendingText,
  showCollapsedText,
  collapsedTaskTitle,
  todoTimer = null,
  todoRotation = null,
  collapsedTodoCount,
  todoBadge,
  collapsedItem,
  onSwitchCollapsedItem,
  collapsedLyrics,
  lyricsPreview,
  collapsedLayout,
  battery,
  batteryEstimate,
  batteryDisplay,
  batteryReadoutStyle,
  collapsedOrder,
  collapsedCover,
  lyricsSettings,
  pageOrder,
  pageButtonStyle,
  onPageOrderChange,
  agentSession,
  activeAgentSessionCount,
  mediaState,
  agentVisualState,
  agentStatusLabel,
  features,
  shelfCount,
  quotaAlert = null, batteryAlert = null, rainAlert = null,
  onOpenPage,
  onWindowDragStart,
  onCollapse,
  onResetPosition,
  minimizesToTray,
  onMinimize,
  onOpenTranslator,
  onOpenSettings,
  onTuck,
  onContextTuck,
  onReveal,
  clickTuckedToOpen = false,
  onClickTucked,
  onPageChange,
  children,
}: IslandShellProps) {
  const t = useTranslation();
  const isExpanded = mode === "expanded";
  const ctrlDrag = useWindowDragGesture(!isExpanded || isTucked || positionLocked || !expandedCtrlDrag, () => onWindowDragStart("ctrl"), true);
  const glass = isGlass(material);
  const isLiquidGlass = material === "liquidGlass";
  const isPreparing = useIslandPreparing(isExpanded);
  const islandRef = useRef<HTMLElement>(null);
  const wheelSwitches = !isExpanded && !isTucked && !preview && !quotaAlert && !batteryAlert && !lyricsPreview;
  useCollapsedWheelSwitch(islandRef, wheelSwitches ? onSwitchCollapsedItem ?? null : null);
  const tuckMorphClass = useTuckMorph(isTucked, tuckStyle);
  const contentRef = usePageFadeIn<HTMLDivElement>(page, mode);
  const panelRef = useMotionLayer<HTMLDivElement>(mode, page, expandedHeight);
  const qqNotificationCount = qqNotifications.snapshot.items.length;
  const wechatPending = wechatReminders.snapshot.pending;
  const officePending = usePendingOfficeSource();
  const className = [
    "island",
    `island--${mode}`,
    `island--${isPluginPage(page) ? "plugin" : page}`,
    `island--material-${material}`,
    isPreparing && !isExpanded ? "island--preparing" : "",
    isDetached || islandShape === "capsule" ? "island--detached" : "island--docked",
    islandShape === "capsule" ? "island--capsule" : "",
    isTucked ? "island--tucked" : "",
    breatheTuckedLine ? "island--unseen-breathing" : "",
    tuckMorphClass,
    topEdgeShoulders && islandShape !== "capsule" ? "island--shoulders" : "",
    glass ? `island--glass-${nativeGlassState}` : "",
    showTitle ? "" : "island--title-hidden",
    notice && !isExpanded ? "island--notice" : "",
    widthMoving && !isExpanded ? "island--width-motion" : "",
  ].filter(Boolean).join(" ");
  let collapsedLabel = t.island.appName;
  if (showCollapsedText && collapsedItem === "todo") {
    if (todoTimer) collapsedLabel = t.todo.actionOnTask(todoTimer.notified ? t.todo.timeUp : t.todo.countdown, collapsedTaskTitle ?? "");
    else if (collapsedTaskTitle) collapsedLabel = t.messages.collapsedTask(collapsedTaskTitle);
    else if (collapsedTodoCount !== null) collapsedLabel = collapsedTodoCount === 0 ? t.island.allTodosDone : t.island.pendingTodos(collapsedTodoCount);
  } else if (showCollapsedText && collapsedItem === "agent" && agentSession) {
    collapsedLabel = t.island.agentSession(agentSession.label, agentSession.title);
  } else if (showCollapsedText && collapsedItem === "lyrics") {
    collapsedLabel = t.island.collapsedLyricsLabel;
  }
  return (
    <section
      ref={islandRef}
      className={className}
      aria-label={collapsedLabel}
      onPointerDownCapture={ctrlDrag.prepareWindowDrag}
      onPointerMoveCapture={ctrlDrag.handleWindowDragMove}
      onPointerUpCapture={ctrlDrag.cancelWindowDrag}
      onPointerCancelCapture={ctrlDrag.cancelWindowDrag}
      onClickCapture={(event) => {
        if (!ctrlDrag.didDragRef.current || event.detail === 0) return;
        ctrlDrag.didDragRef.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        if (isTucked && clickTuckedToOpen) {
          onClickTucked?.();
          return;
        }
        if (!isExpanded && event.target === event.currentTarget) {
          onOpenPage(page);
        }
      }}
      onContextMenu={() => {
        // The native menu is already suppressed (main.tsx); here it tucks the collapsed island.
        if (rightClickTucks(mode, isTucked)) onContextTuck();
      }}
      onMouseEnter={() => {
        if (isTucked) {
          onReveal();
        }
      }}
    >
      {glass && <span className="island__glass-shadow" aria-hidden="true" />}
      <div
        className="island__surface"
        onTransitionRun={glass ? updateShoulderMotion : undefined}
        onTransitionCancel={glass ? updateShoulderMotion : undefined}
        onTransitionEnd={glass ? updateShoulderMotion : undefined}
      >
        <div
          className={glass ? "island__material island__material--glass" : "island__material"}
          style={{ "--island-shouldered-shape": shoulderedShapeCss(isExpanded ? islandCornerShape : "round") } as CSSProperties}
          aria-hidden="true"
        >
          {/* Outside .island__glass, whose top fades out when attached (IslandTopEdge.css). */}
          {glass && <div className="island__glass-backdrop"><canvas /></div>}
        </div>
        <div className="island__surface-contents">
          {glass && (
            <div className="island__glass" aria-hidden="true">
              {isLiquidGlass && <span className="island__glass-refraction" />}
            </div>
          )}
          <IslandCollapsedBar
            qqMail={qqMail}
            qqNotifications={qqNotifications}
            wechatReminders={wechatReminders}
            telegram={telegram}
            preview={preview}
            noticeReader={notice?.reader ? { scrolls: notice.scrolls } : null}
            animateWidth={widthMoving}
            page={page}
            isExpanded={isExpanded}
            isTucked={isTucked}
            positionLocked={positionLocked}
            showTitle={showTitle}
            brandText={brandText}
            pendingText={pendingText}
            showCollapsedText={showCollapsedText}
            collapsedLabel={collapsedLabel}
            collapsedTaskTitle={collapsedTaskTitle}
            todoTimer={todoTimer}
            todoRotation={todoRotation}
            collapsedTodoCount={collapsedTodoCount}
            todoBadge={todoBadge}
            collapsedItem={collapsedItem}
            collapsedLyrics={collapsedLyrics}
            lyricPreviewText={lyricsPreview ? t.settings.lyrics.widthSample : undefined}
            collapsedLayout={collapsedLayout}
            battery={battery}
            batteryEstimate={batteryEstimate}
            batteryDisplay={batteryDisplay}
            batteryReadoutStyle={batteryReadoutStyle}
            collapsedOrder={collapsedOrder}
            collapsedCover={collapsedCover}
            lyricsSettings={lyricsSettings}
            agentSession={agentSession}
            agentSessionCount={features.agents ? activeAgentSessionCount : null}
            mediaState={mediaState}
            showMusic={features.music}
            shelfCount={shelfCount}
            quotaAlert={quotaAlert} batteryAlert={batteryAlert} rainAlert={rainAlert}
            agentVisualState={agentVisualState}
            onOpenPage={onOpenPage}
            onOpenMessages={onOpenMessages}
            onPreviewViewed={onPreviewViewed}
            onWindowDragStart={onWindowDragStart}
            onTuck={onTuck}
          />

          <div
            ref={panelRef}
            id="island-panel"
            className="island__expanded"
            aria-hidden={!isExpanded}
            inert={!isExpanded}
          >
            <IslandHeader
              onDragHeader={isExpanded && !isTucked && !positionLocked ? () => onWindowDragStart("header") : undefined}
              isExpanded={isExpanded && !isTucked}
              page={page}
              features={features}
              pageOrder={pageOrder}
              pageButtonStyle={pageButtonStyle}
              onPageOrderChange={onPageOrderChange}
              showTitle={showTitle}
              isDetached={isDetached}
              agentVisualState={agentVisualState}
              agentStatusLabel={agentStatusLabel}
              qqNotificationCount={qqNotificationCount}
              wechatPending={wechatPending}
              telegramPending={Boolean(telegram?.active && telegram.snapshot.items.length)}
              officePending={officePending}
              onPageChange={onPageChange}
              onCollapse={onCollapse}
              onOpenSettings={onOpenSettings}
              onOpenMessages={onOpenMessages}
              onOpenTranslator={onOpenTranslator}
              onResetPosition={onResetPosition}
              minimizesToTray={minimizesToTray}
              onMinimize={onMinimize}
            />
            <div ref={contentRef} className="island__content">{children}</div>
          </div>
        </div>
      </div>
    </section>
  );
}
