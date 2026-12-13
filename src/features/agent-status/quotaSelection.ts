import { AGENT_QUOTA_SOURCES } from "../appearance/settingsLimits.ts";
import type { AgentQuotaSource, IslandSettings } from "../appearance/types";

export type SelectableQuotaSource = AgentQuotaSource | "minimax";
type QuotaSelection = Pick<IslandSettings, "agentQuotaSources" | "agentShowMinimaxQuota">;

/** One selection for the cards and the Agent page; keep the existing stored source enum intact. */
export function quotaSources(settings: QuotaSelection): readonly SelectableQuotaSource[] {
  return settings.agentShowMinimaxQuota ? [...settings.agentQuotaSources, "minimax"] : settings.agentQuotaSources;
}

export function quotaSourceSelected(settings: QuotaSelection, source: SelectableQuotaSource) {
  return source === "minimax" ? settings.agentShowMinimaxQuota : settings.agentQuotaSources.includes(source);
}

export function withQuotaSource<T extends QuotaSelection>(settings: T, source: SelectableQuotaSource, checked: boolean): T {
  return source === "minimax" ? { ...settings, agentShowMinimaxQuota: checked } : {
    ...settings,
    agentQuotaSources: AGENT_QUOTA_SOURCES.filter((item) => item === source ? checked : settings.agentQuotaSources.includes(item)),
  };
}
