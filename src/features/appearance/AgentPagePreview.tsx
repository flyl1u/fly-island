import { useRef, type ReactNode } from "react";
import { Archive, ArrowDownUp, Bot, CircleMinus, RotateCcw, Settings } from "lucide-react";
import claudeCodeIcon from "../../assets/brands/claude-code.png";
import { useLocale, useTranslation } from "../../i18n";
import { QuotaRings } from "../agent-status/AgentQuotaRings";
import { PageButtonContent } from "./PageButtonContent";
import { barPageClass, barPageVisual, DRAWER_ICON } from "./pageIcons";
import { isPluginBarPage, type BarPluginPage } from "./barRegistry";
import { usePageButtonLabels } from "./usePageButtonLabels";
import type { PageButtonStyle, PageDot } from "./types";
import "./AgentPagePreview.css";

/** Product names, the same in every language. */
const SAMPLE_MODEL = "Opus 5.5 · Xhigh";
const SAMPLE_TOOL = "PowerShell";
/** Percent left of the 5-hour (outer ring) and 7-day (inner) windows. */
const SAMPLE_QUOTAS = [
  { agent: "claude", outer: 84, inner: 41 },
  { agent: "codex", outer: 93, inner: 92 },
] as const;
const SAMPLE_TOOL_DETAIL = "pnpm verify";
const HEADER_BUTTONS = [Settings, RotateCcw, CircleMinus];
const LABELED_HEADER_BUTTONS = [ArrowDownUp, Settings, CircleMinus];

function ClaudeIcon() {
  return <img className="agent-page-preview__provider" src={claudeCodeIcon} alt="" draggable={false} />;
}

function Row({ light, project, title, status, model, below }: {
  light: "needs" | "your-turn" | "done";
  project: string;
  title: string;
  status: string;
  model?: string;
  /** The working line under the title, on a session mid-turn. */
  below?: ReactNode;
}) {
  return (
    <span className={`agent-page-preview__row agent-page-preview__row--${light}`}>
      <span className="agent-page-preview__dot" />
      <span className="agent-page-preview__main">
        <span className="agent-page-preview__heading">
          <span className="agent-page-preview__title">{project} · {title}</span>
          {model && <span className="agent-page-preview__model">{model}</span>}
          <span className="agent-page-preview__status">{status}</span>
          <ClaudeIcon />
          <Archive className="agent-page-preview__archive" size={9} strokeWidth={2} />
        </span>
        {below}
      </span>
    </span>
  );
}

/**
 * The expanded island in the appearance preview, drawn small: the header (Agent light, page dots,
 * window buttons), the quota rings and the Agent page's list view, laid out as on the island
 * (IslandHeader, AgentQuotaRings, AgentSessionsPanel) with sample sessions.
 */
export function AgentPagePreview({ pageOrder, showDrawer, plugins, pageButtonStyle }: {
  pageOrder: PageDot[]; showDrawer: boolean; plugins: readonly BarPluginPage[]; pageButtonStyle: PageButtonStyle;
}) {
  const t = useTranslation();
  const { locale } = useLocale();
  const showIcons = pageButtonStyle !== "capsule";
  const labeled = pageButtonStyle === "iconLabel";
  const dotsRef = useRef<HTMLSpanElement>(null);
  const labelRowProps = usePageButtonLabels(dotsRef, labeled, "agents");
  const pageClass = labeled ? "agent-page-preview__page agent-page-preview__page--icon-label" : "agent-page-preview__page";
  const { sessions } = t.settings.appearance.preview;
  const { phase } = t.agent;
  const { justNow, minutesAgo, yourTurn } = t.agent.sessions;
  return (
    <div className="agent-page-preview" aria-hidden="true">
      <span className={labeled ? "agent-page-preview__header agent-page-preview__header--icon-label" : "agent-page-preview__header"}>
        {!labeled && (showIcons
          ? <Bot className="agent-page-preview__light" size={16} strokeWidth={1.5} absoluteStrokeWidth />
          : <span className="agent-page-preview__light agent-page-preview__light--capsule" />)}
        <span
          className={labeled ? "agent-page-preview__dots agent-page-preview__dots--icon-label" : "agent-page-preview__dots"}
          ref={dotsRef}
          {...labelRowProps}
        >
          {labeled && (
            <span className={`${pageClass} agent-page-preview__page--agents`} data-page-button="agents" data-page-button-current="">
              <PageButtonContent icon={<Bot size={16} strokeWidth={1.5} absoluteStrokeWidth />} label={t.island.agentPage} />
            </span>
          )}
          {pageOrder.map((page) => {
            const { Icon, label } = barPageVisual(page, plugins, t, locale);
            const withLabel = labeled && !isPluginBarPage(page);
            return (
              <span key={page} className={`${withLabel ? pageClass : "agent-page-preview__page"} agent-page-preview__page--${barPageClass(page)}`}
                data-page-button={withLabel ? page : undefined} data-page-button-fixed={labeled && !withLabel ? "" : undefined}>
                {showIcons ? <PageButtonContent
                  icon={<Icon size={16} strokeWidth={1.5} absoluteStrokeWidth />}
                  label={withLabel ? label : undefined}
                /> : <span />}
              </span>
            );
          })}
          {showDrawer && (
            <span className={`${pageClass} agent-page-preview__page--drawer`} data-page-button={labeled ? "drawer" : undefined}>
              <PageButtonContent icon={<DRAWER_ICON size={16} strokeWidth={1.5} absoluteStrokeWidth />} label={labeled ? t.island.drawer : undefined} />
            </span>
          )}
        </span>
        <span className="agent-page-preview__buttons">
          {(labeled ? LABELED_HEADER_BUTTONS : HEADER_BUTTONS).map((Icon, index) => (
            <span key={index} className="agent-page-preview__button"><Icon size={10} strokeWidth={2} /></span>
          ))}
        </span>
      </span>

      <span className="agent-page-preview__usage">
        {SAMPLE_QUOTAS.map(({ agent, outer, inner }) => (
          <span key={agent} className={`agent-page-preview__quota agent-page-preview__quota--${agent}`}>
            <QuotaRings outer={outer} inner={inner} provider={agent === "claude" ? "claudeCode" : "codex"} />
          </span>
        ))}
      </span>

      <span className="agent-page-preview__list">
        <Row
          light="needs"
          {...sessions.needs}
          status={`${phase.waiting} · ${justNow}`}
          model={SAMPLE_MODEL}
          below={(
            <span className="agent-page-preview__tool">
              <span className="agent-page-preview__tool-name">{SAMPLE_TOOL}</span> {SAMPLE_TOOL_DETAIL}
            </span>
          )}
        />
        <Row light="your-turn" {...sessions.yourTurn} status={`${yourTurn} · ${justNow}`} />
        <Row light="done" {...sessions.done} status={minutesAgo(16)} />
      </span>
    </div>
  );
}
