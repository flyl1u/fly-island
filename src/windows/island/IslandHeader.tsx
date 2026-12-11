import { useRef } from "react";
import { usePointerReorder } from "../../components/reorder/usePointerReorder";
import { PageButtonContent } from "../../features/appearance/PageButtonContent";
import { barPageClass, barPageVisual, DRAWER_ICON } from "../../features/appearance/pageIcons";
import { isPluginBarPage } from "../../features/appearance/barRegistry";
import type { PageBarControls } from "../../features/appearance/barLayout";
import { usePageButtonLabels } from "../../features/appearance/usePageButtonLabels";
import type { PageButtonStyle, PageDot } from "../../features/appearance/types";
import { Bot, CircleDot, CircleMinus, RotateCcw, Settings } from "lucide-react";
import type { AgentVisualState } from "../../features/agent-status/status";
import { useCommunityInvite } from "../../features/updater/useCommunityInvite";
import { useUpdatePending } from "../../features/updater/useUpdatePending";
import type { MessageSource, OfficeSource } from "../../features/messages/messagePreview";
import { useLocale, useTranslation } from "../../i18n";
import { useWindowDragGesture } from "./useWindowDragGesture";
import type { IslandFeatures } from "./features";
import type { IslandPage } from "./types";
import { IslandPageButton, type PageAttention } from "./IslandPageButton";
import { PageDrawerPopover } from "./PageDrawerPopover";
import { usePageDrawer } from "./usePageDrawer";
import "./IslandHeader.css";
import "./IslandUpdateDot.css";
import "./IslandWindowButtons.css";

type IslandHeaderProps = {
  isExpanded: boolean;
  page: IslandPage;
  features: IslandFeatures;
  /** Order of the page dots; a drag saves a new one. */
  pageBar: PageBarControls;
  pageButtonStyle: PageButtonStyle;
  showTitle: boolean;
  isDetached: boolean;
  agentVisualState: AgentVisualState;
  agentStatusLabel: string;
  qqNotificationCount: number;
  wechatPending: boolean;
  telegramPending?: boolean;
  /** The first switched-on office client (DingTalk, Feishu, WeCom) with a new reminder. */
  officePending: OfficeSource | null;
  onPageChange: (page: IslandPage) => void;
  onCollapse: () => void;
  onOpenSettings: () => void;
  onOpenMessages: (source: MessageSource) => void;
  /** Opens translation (its island page or its own window); null when translation is off. */
  onOpenTranslator: (() => void) | null;
  onResetPosition: () => void;
  /** False when minimizing tucks the island to the top edge instead. */
  minimizesToTray: boolean;
  onMinimize: () => void;
  onDragHeader?: () => void;
};

function IslandHeaderAgent({ style, enabled, active, state, statusLabel, onOpen }: {
  style: PageButtonStyle;
  enabled: boolean;
  active: boolean;
  state: AgentVisualState;
  statusLabel: string;
  onOpen: () => void;
}) {
  const t = useTranslation();
  const iconClass = `island__agent-status-icon island__agent-status-icon--${state}`;
  const capsule = style === "capsule";
  const labeled = style === "iconLabel";

  if (!enabled) {
    return capsule
      ? <span className={`island__agent-capsule ${iconClass}`} role="img" aria-label={statusLabel} />
      : <CircleDot className={iconClass} size={16} strokeWidth={1.5} absoluteStrokeWidth aria-label={statusLabel} />;
  }

  return (
    <button
      className={[
        "island__agent-button",
        capsule && "island__agent-button--capsule",
        labeled && "dot-button dot-button--icon dot-button--icon-label",
        active && (labeled ? "dot-button--active" : "island__agent-button--active"),
      ].filter(Boolean).join(" ")}
      type="button"
      data-tip={t.island.agentPage}
      data-page-button={labeled ? "agents" : undefined}
      data-page-button-current={labeled && active ? "" : undefined}
      aria-label={`${statusLabel} · ${t.agent.sessions.open}`}
      aria-pressed={active}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      {capsule
        ? <span className={`island__agent-capsule ${iconClass}`} aria-hidden="true" />
        : <PageButtonContent
            icon={<Bot className={iconClass} size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />}
            label={labeled ? t.island.agentPage : undefined}
          />}
    </button>
  );
}

/**
 * Header of the expanded island: agent status, page dots (translation among them), collapse
 * target and window actions.
 */
export function IslandHeader({
  isExpanded,
  page,
  features,
  pageBar,
  pageButtonStyle,
  showTitle,
  isDetached,
  agentVisualState,
  agentStatusLabel,
  qqNotificationCount,
  wechatPending,
  telegramPending,
  officePending,
  onPageChange,
  onCollapse,
  onOpenSettings,
  onOpenMessages,
  onOpenTranslator,
  onResetPosition,
  minimizesToTray,
  onMinimize,
  onDragHeader,
}: IslandHeaderProps) {
  const t = useTranslation();
  const { locale } = useLocale();
  // A red dot leads to the community group in About until it has been opened.
  const community = useCommunityInvite();
  const communityPending = community.pending;
  const updatePending = useUpdatePending();
  const labeled = pageButtonStyle === "iconLabel";
  const reminderNames = [telegramPending ? t.messages.sourceLabels.telegram : null, officePending && t.messages.sourceLabels[officePending]].filter(Boolean);
  const messageBadgeLabel = t.messages.badge(qqNotificationCount, wechatPending, reminderNames.join(", "));
  const dotsRef = useRef<HTMLDivElement>(null);
  const { containerRef, containerProps: reorder, itemProps: dotProps, draggingId: draggingDot, wasDragged: wasDotDragged, dragOverZone } =
    usePointerReorder([...pageBar.bar, ...pageBar.drawer], pageBar.onReorder, "x", labeled ? "midpoint" : "edge", {
      axes: { bar: "x", drawer: "grid" },
      onDrop: (id, zone, before) => pageBar.onMove(id, zone === "drawer" ? "drawer" : "bar", before),
    });
  const drawer = usePageDrawer(isExpanded, pageBar.hasDrawer, page, wasDotDragged);
  const drawerActive = pageBar.drawer.some((dot) => dot === page);
  const labelRowProps = usePageButtonLabels(dotsRef, labeled, drawerActive ? "drawer" : page);
  const drag = useWindowDragGesture(!onDragHeader, () => onDragHeader?.());
  const pluginPages = features.pluginPages ?? [];
  const attention = (dot: PageDot): PageAttention | undefined => {
    if (dot === "todo" && updatePending) return "update";
    if (dot === "qq" && (qqNotificationCount > 0 || wechatPending || telegramPending || officePending)) return "messages";
    if (pluginPages.some((plugin) => plugin.page === dot && plugin.attention)) return "plugin";
  };
  const renderDot = (dot: PageDot, cell = false) => {
    const { Icon, label } = barPageVisual(dot, pluginPages, t, locale);
    const plugin = isPluginBarPage(dot);
    const ariaLabel = dot === "qq" ? t.messages.label(messageBadgeLabel)
      : dot === "todo" ? updatePending ? t.island.todoListWithUpdate : t.island.todoList
        : dot === "clipboard" ? t.island.clipboardHistory : dot === "translation" ? t.translator.title
          : dot === "music" ? t.island.music : dot === "shelf" ? t.island.shelf : label;
    return <IslandPageButton key={dot} idForPage={dot} kind={barPageClass(dot)} Icon={Icon} label={label}
      styleMode={cell || plugin && labeled ? "icon" : pageButtonStyle} cell={cell}
      fixedLabelWidth={!cell && plugin && labeled} active={page === dot} dragging={draggingDot === dot} attention={attention(dot)}
      aria-label={ariaLabel} aria-pressed={dot === "qq" ? page === dot : undefined}
      aria-current={dot !== "qq" && page === dot ? "page" : undefined}
      title={cell ? label : undefined} {...dotProps(dot)}
      onClick={(event) => {
        event.stopPropagation();
        if (wasDotDragged()) return;
        drawer.close(event.detail === 0 && cell);
        if (dot === "translation") onOpenTranslator?.();
        else if (dot === "qq") onOpenMessages(wechatPending ? "wechat" : telegramPending ? "telegram" : officePending ?? "qq");
        else onPageChange(dot);
      }} />;
  };

  const agent = (
    <IslandHeaderAgent
      style={pageButtonStyle}
      enabled={features.agents}
      active={page === "agents"}
      state={agentVisualState}
      statusLabel={agentStatusLabel}
      onOpen={() => onPageChange("agents")}
    />
  );
  const agentInRow = labeled && features.agents;
  const title = (
    <div className="island__title" data-page-button-fixed={labeled ? "" : undefined}>
      {!agentInRow && agent}
      {showTitle && <span>fly-island</span>}
    </div>
  );
  const collapseTarget = (
    <button
      className="island__collapse-target"
      type="button"
      aria-label={t.island.collapseIsland}
      data-window-drag="false"
      data-reorder-drop="bar"
      onClick={onCollapse}
    />
  );

  return (
    <header className={labeled ? "island__header island__header--icon-label" : "island__header"}
      ref={(node) => { containerRef.current = node; }}
      onPointerDown={drag.prepareWindowDrag}
      onPointerMove={(event) => { reorder.onPointerMove(event); drag.handleWindowDragMove(event); }}
      onPointerUp={(event) => { reorder.onPointerUp(event); drag.cancelWindowDrag(); }}
      onPointerCancel={() => { reorder.onPointerCancel(); drag.cancelWindowDrag(); }}
      onLostPointerCapture={reorder.onLostPointerCapture}
    >
      {!labeled && title}
      <div
        className={labeled ? "editor-dots editor-dots--icon-label" : "editor-dots"}
        aria-label={t.island.editor}
        data-reorder-zone="bar"
        {...labelRowProps}
        ref={dotsRef}
      >
        {agentInRow && agent}
        {labeled && (!agentInRow || showTitle) && title}
        {pageBar.bar.map((dot) => renderDot(dot))}
        {pageBar.hasDrawer && <IslandPageButton ref={drawer.triggerRef} idForPage="drawer" kind="drawer" Icon={DRAWER_ICON}
          label={t.island.drawer} styleMode={labeled ? "iconLabel" : "icon"} active={drawer.open || drawerActive || dragOverZone === "drawer"}
          attention={pageBar.drawer.some((dot) => attention(dot)) ? "update" : undefined}
          data-reorder-drop="drawer" aria-haspopup="dialog" aria-expanded={drawer.open} aria-controls={drawer.mounted ? "island-page-drawer" : undefined}
          data-page-button-current={labeled && drawerActive ? "" : undefined}
          onClick={(event) => { event.stopPropagation(); if (!wasDotDragged()) drawer.toggle(event.detail === 0); }}
          onKeyDown={(event) => { if (drawer.open && event.key === "ArrowDown") { event.preventDefault(); drawer.focusFirst(); } }} />}
        {labeled && collapseTarget}
      </div>
      {drawer.mounted && <PageDrawerPopover open={drawer.open} triggerRef={drawer.triggerRef} popupRef={drawer.popupRef}
        count={pageBar.drawer.length} barKey={`${pageBar.bar.join()};${pageButtonStyle}`} label={t.island.drawer} emptyLabel={t.island.drawerEmpty}>
        {pageBar.drawer.map((dot) => renderDot(dot, true))}
      </PageDrawerPopover>}
      {!labeled && collapseTarget}

      <div className="window-actions">
        <button
          className={`island-window-button island-settings-button${page === "settings" ? " island-window-button--active" : ""}`}
          type="button"
          aria-label={communityPending ? t.island.settingsWithNews : t.settings.title}
          aria-pressed={page === "settings"}
          onClick={(event) => {
            event.stopPropagation();
            // The community dot is a one-time hint: the first click on it clears it for good.
            if (communityPending) community.markSeen();
            onOpenSettings();
          }}
        >
          <Settings size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          {communityPending && <span className="island-settings-button__dot" aria-hidden="true" />}
        </button>
        {/* Only once the island has been moved: at its default place the button would do nothing. */}
        {isDetached && (
          <button
            className="island-window-button island-reset-button"
            type="button"
            aria-label={t.island.resetPositionLabel}
            onClick={(event) => {
              event.stopPropagation();
              onResetPosition();
            }}
          >
            <RotateCcw size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          </button>
        )}
        <button
          className="island-window-button"
          type="button"
          aria-label={minimizesToTray ? t.island.minimizeToTray : t.island.tuckToTop}
          onClick={(event) => {
            event.stopPropagation();
            onMinimize();
          }}
        >
          <CircleMinus size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
