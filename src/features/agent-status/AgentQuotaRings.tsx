import { useState } from "react";
import { useTranslation } from "../../i18n";
import type { AgentProvider, AgentUsage } from "./api";
import { openWorkbuddyLogin } from "./api";
import { isStale, percentLeft, quotaRings, untilReset, usageLineCount, windowLabel, windowSummary, type AgentUsages } from "./usage";
import { useAgentUsages } from "./useAgentUsages";
import { DshProblemNote, DshQuotaRing } from "./DshQuotaRing";
import { QuotaRings } from "./QuotaRings";
import { RelayQuotaRings } from "./RelayQuotaRing";
import { WorkbuddyQuotaRing } from "./WorkbuddyQuotaRing";
import { AGENT_PROVIDER_LABELS } from "./status";
import "./AgentQuotaRings.css";
import { PluginQuotaRings } from "./PluginQuotaRings";

export { QUOTA_COLORS } from "./quotaColors";

const EMPTY_SOURCE_USAGE: Record<"claudeCode" | "codex" | "kimiCode" | "zcode" | "antigravity", AgentUsage> = {
  claudeCode: { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "hud" },
  codex: { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "codex" },
  kimiCode: { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "kimi" },
  zcode: { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "zcode" },
  antigravity: { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "antigravity" },
};

/**
 * The quota row: each app has a short-window arc above its logo and a weekly arc below.
 * Balances reuse the shape without inventing a percentage denominator.
 * Any source ticked in settings stays visible with dim unknown arcs even when unreadable/expired.
 */
export function AgentQuotaRings({ usages: given }: { usages?: AgentUsages }) {
  const text = useTranslation().agent.usage;
  const own = useAgentUsages(given === undefined);
  const usages = given ?? own;
  const enabled = new Set(usages.enabledSources ?? []);
  const agents: ["claudeCode" | "codex" | "kimiCode" | "zcode" | "antigravity", AgentUsage | null][] = [
    ["claudeCode", usages.claude],
    ["codex", usages.codex],
    ["kimiCode", usages.kimi ?? null],
    ["zcode", usages.zcode ?? null],
    ["antigravity", usages.antigravity ?? null],
  ];
  const shown = agents.flatMap<[AgentProvider, AgentUsage, boolean]>(([provider, usage]) => {
    const keepEmpty = enabled.has(provider);
    const resolved = usage ?? (keepEmpty ? EMPTY_SOURCE_USAGE[provider] : null);
    return resolved && quotaRings(resolved, keepEmpty) !== null ? [[provider, resolved, keepEmpty]] : [];
  });
  if (usageLineCount(usages) === 0) return null;
  const showDsh = Boolean(usages.dsh?.wallets.length);
  const showRelay = Boolean(usages.relay?.accounts.length);
  const workbuddyNeedsLogin = enabled.has("workbuddy")
    && (usages.workbuddyStatus === "loginRequired" || usages.workbuddyStatus === "signedOut");
  return (
    <div className="agent-quota">
      {shown.map(([provider, usage, keepEmpty]) => <AgentQuota key={provider} provider={provider} usage={usage} now={usages.readAt} keepEmpty={keepEmpty} />)}
      {showDsh && usages.dsh ? <DshQuotaRing usage={usages.dsh} now={usages.readAt} />
        : usages.dshProblem ? <DshProblemNote problem={usages.dshProblem} />
          : enabled.has("dsh") && <QuotaRingPair provider="dsh" outer={null} inner={null} label={text.rings(text.dshLabel, [])} hints={[text.ringUnknown(text.dshLabel), text.ringUnknown(text.dshLabel)]} />}
      {usages.workbuddy ? <WorkbuddyQuotaRing usage={usages.workbuddy} now={Math.max(usages.readAt, usages.workbuddy.updatedAt)} />
        : workbuddyNeedsLogin ? <WorkbuddyLoginPrompt status={usages.workbuddyStatus === "signedOut" ? "signedOut" : "loginRequired"} />
          : enabled.has("workbuddy") && <QuotaRingPair provider="workbuddy" outer={null} inner={null} label={text.rings(text.workbuddy.label, [])} hints={[text.ringUnknown(text.workbuddy.label), text.ringUnknown(text.workbuddy.label)]} />}
      {showRelay && usages.relay ? <RelayQuotaRings usage={usages.relay} now={usages.readAt} />
        : enabled.has("relay") && <QuotaRingPair provider="relay" outer={null} inner={null} label={text.rings(text.relay.source, [])} hints={[text.ringUnknown(text.relay.source), text.ringUnknown(text.relay.source)]} />}
      <PluginQuotaRings items={usages.plugins ?? []} />
    </div>
  );
}

/**
 * In place of the WorkBuddy ring when the sign-in is expired or missing: the hover card
 * says so and points at sign-in, and selecting the ring opens the login window. A
 * transient read failure keeps the dim unknown ring instead.
 */
function WorkbuddyLoginPrompt({ status }: { status: "loginRequired" | "signedOut" }) {
  const text = useTranslation().agent.usage;
  const [busy, setBusy] = useState(false);
  const prompt = status === "signedOut" ? text.workbuddy.signInPrompt : text.workbuddy.loginPrompt;
  const open = () => {
    if (busy) return;
    setBusy(true);
    void openWorkbuddyLogin().catch(() => undefined).finally(() => setBusy(false));
  };
  return (
    <QuotaRingPair
      provider="workbuddy"
      outer={null}
      inner={null}
      label={text.rings(text.workbuddy.label, [prompt])}
      hints={[prompt, prompt]}
      onClick={open}
    />
  );
}

function AgentQuota({ provider, usage, now, keepEmpty }: { provider: AgentProvider; usage: AgentUsage; now: number; keepEmpty: boolean }) {
  const text = useTranslation().agent.usage;
  const rings = quotaRings(usage, keepEmpty);
  if (!rings) return null;
  const label = provider === "claudeCode" ? text.label : provider === "codex" ? text.codexLabel : AGENT_PROVIDER_LABELS[provider];
  const stale = isStale(usage, now);
  const ringWindows = [rings.outer, rings.inner].flatMap((window) => (window ? [windowSummary(windowLabel(usage, window, text), window, now, text)] : []));
  const hint = (window: typeof rings.outer, fallback: string) => {
    if (!window) return text.ringUnknown(fallback);
    const label = window === usage.sevenDay ? text.weekly : windowLabel(usage, window, text);
    const remaining = text.ringHint(label, percentLeft(window));
    const reset = untilReset(window.resetsAt, now);
    return reset ? `${remaining} · ${text.resetsIn(reset)}` : remaining;
  };
  return (
      <QuotaRingPair
        provider={provider}
        outer={rings.outer ? percentLeft(rings.outer) : null}
        inner={rings.inner ? percentLeft(rings.inner) : null}
        stale={stale}
        label={text.rings(label, ringWindows)}
        hints={[hint(rings.outer, text.fiveHour), hint(rings.inner, text.weekly)]}
      />
  );
}

/**
 * One agent's arcs and logo, with a single keyboard-accessible hover target.
 */
export function QuotaRingPair({
  provider,
  outer,
  inner,
  size = 24,
  stale = false,
  label,
  hints,
  onClick,
}: {
  provider: AgentProvider;
  /** Percent left of the upper and lower windows; null means unknown. */
  outer: number | null;
  inner: number | null;
  size?: number;
  stale?: boolean;
  label?: string;
  hints?: readonly [string, string];
  /** Selecting the ring runs this (e.g. open sign-in); without it the ring only shows its hover card. */
  onClick?: () => void;
}) {
  return (
    <span
      className={`agent-quota__agent agent-quota__agent--${provider}${stale ? " agent-quota__agent--stale" : ""}`}
      role={label ? "group" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <QuotaRings outer={outer} inner={inner} size={size} provider={provider} hints={hints} onClick={onClick} />
    </span>
  );
}

export { QuotaRings } from "./QuotaRings";
