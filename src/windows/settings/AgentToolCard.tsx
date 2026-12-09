import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { SettingsSwitch } from "../../components/settings/SettingsSwitch";
import { AgentProviderIcon } from "../../features/agent-status/AgentProviderIcon";
import type { AgentProvider } from "../../features/agent-status/api";
import { useTranslation } from "../../i18n";
import type { SettingsSearchTarget } from "./useSettingsSearch";
import "./AgentToolCard.css";

export type ToolBadge = "running" | "interrupted" | "disconnected" | "expired";
export type ToolSection = "connection" | "sessions" | "quota" | "reminders";
const SECTION_ORDER: readonly ToolSection[] = ["connection", "sessions", "quota", "reminders"];

/** A shared card for built-in and plugin agents. Source switches always keep their old meaning. */
export function AgentToolCard({ toolKey, name, provider, pluginId, enabled, switchDisabled = false,
  onToggle, hint, sourceLabel, badge, sections, permissions, error, target, indexing = false }: {
  toolKey: string;
  name: string;
  provider: AgentProvider;
  pluginId?: string;
  enabled: boolean;
  switchDisabled?: boolean;
  onToggle: (checked: boolean) => void;
  hint?: string;
  sourceLabel?: string;
  badge?: ToolBadge;
  sections: Partial<Record<ToolSection, ReactNode>>;
  permissions?: ReactNode;
  error?: string;
  target?: SettingsSearchTarget | null;
  indexing?: boolean;
}) {
  const text = useTranslation().settings.agent;
  const attention = badge === "interrupted" || badge === "expired";
  const requested = target?.anchor === toolKey ? target : null;
  const expandable = SECTION_ORDER.some((section) => sections[section] != null) || permissions != null;
  const [open, setOpen] = useState(() => enabled && (attention || requested !== null));
  const revealed = useRef<SettingsSearchTarget | null>(null);
  const contentId = useId();

  // Only a new reveal request or a transition into attention opens it again. A user may close
  // an attention card and inspect a different tool; a refresh of the same state does not fight them.
  useEffect(() => {
    if (!enabled) setOpen(false);
    else if (attention) setOpen(true);
  }, [enabled, attention]);
  useEffect(() => {
    if (!requested) revealed.current = null;
    else if (enabled && requested !== revealed.current) {
      revealed.current = requested;
      setOpen(true);
    }
  }, [enabled, requested]);

  const expanded = expandable && (indexing || (enabled && open));
  return <section className="settings-group agent-tool-card" data-settings-anchor={toolKey}
    data-agent-tool-enabled={enabled} data-agent-tool-expanded={expanded}>
    <div className="settings-group__card">
      <div className={`agent-tool-card__header${enabled ? "" : " agent-tool-card__header--off"}`}
        data-settings-row="source" data-settings-search-title={sourceLabel ?? text.sources.showOnIsland}
        data-settings-search-labels={JSON.stringify([name, hint ?? "", text.sources.title])}>
        <button type="button" className="agent-tool-card__disclosure" aria-expanded={expandable ? expanded : undefined}
          aria-controls={expandable ? contentId : undefined} disabled={!enabled || !expandable} aria-description={hint}
          onClick={() => setOpen((previous) => !previous)}>
          <AgentProviderIcon provider={provider} pluginId={pluginId} size={24} />
          <span className="settings-group__title settings-row__title agent-tool-card__name">{name}</span>
          {enabled && badge && <span className={`agent-tool-card__badge agent-tool-card__badge--${badge}`}>{text.tools.statuses[badge]}</span>}
          {expandable && <ChevronDown className="agent-tool-card__chevron" size={16} aria-hidden="true" />}
        </button>
        <span className="agent-tool-card__switch">
          <SettingsSwitch checked={enabled} disabled={switchDisabled} onChange={onToggle}
            ariaLabel={sourceLabel === name ? name : `${name} · ${sourceLabel ?? text.sources.showOnIsland}`} />
        </span>
      </div>
      {expanded && <div id={contentId} className="agent-tool-card__body">
        {SECTION_ORDER.map((section) => sections[section] != null && <div className="agent-tool-card__section" key={section} data-settings-section={text.tools[section]}>
          <h3 className="agent-tool-card__section-title">{text.tools[section]}</h3>
          {sections[section]}
        </div>)}
        {error && <div className="settings-group__footer agent-tool-card__error" role="alert">{error}</div>}
        {permissions && <div className="agent-tool-card__permissions">{permissions}</div>}
      </div>}
      {error && !expanded && <div className="settings-group__footer agent-tool-card__error" role="alert">{error}</div>}
    </div>
  </section>;
}
