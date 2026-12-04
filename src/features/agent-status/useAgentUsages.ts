import { useEffect, useMemo, useState } from "react";
import type { SessionFilter } from "./sessionList";
import { dshProblem, getAgentUsage, getAntigravityUsage, getCodexUsage, getDshUsage, getKimiUsage, getRelayUsage, getZcodeUsage, onRelayUsageChanged, onZcodeUsageChanged } from "./api";
import { EMPTY_ANTIGRAVITY_USAGE, EMPTY_USAGES, withoutPastWindows, type AgentUsages } from "./usage";
import { usePlugins } from "../plugins";

/** claude-hud refreshes its snapshot about once a minute; reading local files is cheap. */
const REFRESH_MS = 30_000;
const ALL_SOURCES: SessionFilter = { claudeCode: true, codex: true, dsh: true };

/**
 * Claude's, Codex's and DSH's usage for the Agent page, re-read every 30 seconds while `enabled`.
 * The island reads them even with the page closed, so it can size the page for the lines shown.
 * The caller selects which sources need a read for the rings or alerts.
 */
export function useAgentUsages(enabled: boolean, show: SessionFilter = ALL_SOURCES): AgentUsages {
  const plugins = usePlugins();
  const [usages, setUsages] = useState<AgentUsages>(EMPTY_USAGES);
  const showClaude = show.claudeCode !== false;
  const showCodex = show.codex !== false;
  const showDsh = show.dsh !== false;
  // Plugin-market agents are asked only when the caller names them: they query a web service.
  const showKimi = show.kimiCode === true;
  const showZcode = show.zcode === true;
  const showAntigravity = show.antigravity === true;
  const showRelay = show.relay === true;

  const anyShown = showClaude || showCodex || showDsh || showKimi || showZcode || showAntigravity || showRelay;

  useEffect(() => {
    if (!enabled || !anyShown) {
      setUsages(EMPTY_USAGES);
      return;
    }
    let cancelled = false;
    let requestSeq = 0;
    let zcodeRevision = 0;
    let unlisten: (() => void) | undefined;
    let relayUnlisten: (() => void) | undefined;
    const refresh = () => {
      const seq = ++requestSeq;
      const revision = zcodeRevision;
      const log = (what: string) => (error: unknown) => {
        console.error(`Failed to read the ${what} usage`, error);
        return null;
      };
      void Promise.all([
        showClaude ? getAgentUsage().catch(log("Claude")) : Promise.resolve(null),
        showCodex ? getCodexUsage().catch(log("Codex")) : Promise.resolve(null),
        showDsh ? getDshUsage().then((usage) => ({ usage, problem: null }), (error: unknown) => ({ usage: null, problem: dshProblem(error) })) : Promise.resolve(null),
        showKimi ? getKimiUsage().catch(log("Kimi Code")) : Promise.resolve(null),
        showZcode ? getZcodeUsage().catch(log("Z Code")) : Promise.resolve(null),
        showAntigravity ? getAntigravityUsage().catch(log("Antigravity")) : Promise.resolve(null),
        showRelay ? getRelayUsage().catch(log("Relay")) : Promise.resolve(null),
      ]).then(([claude, codex, dsh, kimi, zcode, antigravity, relay]) => {
        if (cancelled || seq !== requestSeq) return;
        const now = Date.now();
        setUsages((previous) => {
          const next: AgentUsages = {
            claude: withoutPastWindows(claude ?? null, now),
            codex: withoutPastWindows(codex ?? null, now),
            dsh: dsh?.usage ?? null,
            dshProblem: dsh?.problem ?? null,
            kimi: withoutPastWindows(kimi ?? null, now),
            zcode: revision === zcodeRevision ? withoutPastWindows(zcode ?? null, now) : previous.zcode,
            antigravity: withoutPastWindows(antigravity ?? previous.antigravity ?? EMPTY_ANTIGRAVITY_USAGE, now),
            relay: relay ?? null,
            readAt: now,
          };
          const allEmpty = (u: AgentUsages) =>
            !u.claude && !u.codex && !u.dsh && !u.dshProblem && !u.kimi && !u.zcode && !u.relay
            && (!u.antigravity || (u.antigravity.updatedAt === null && !u.antigravity.fiveHour && !u.antigravity.sevenDay && u.antigravity.models.length === 0));
          return allEmpty(previous) && allEmpty(next) ? previous : next;
        });
      });
    };
    if (showZcode) {
      void onZcodeUsageChanged((usage) => {
        if (cancelled) return;
        // A poll started before a settings change must not overwrite the newly checked quota.
        zcodeRevision += 1;
        const now = Date.now();
        setUsages((previous) => ({ ...previous, zcode: withoutPastWindows(usage, now), readAt: now }));
      }).then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      }).catch(() => undefined);
    }
    if (showRelay) {
      void onRelayUsageChanged(() => { if (!cancelled) refresh(); }).then((stop) => {
        if (cancelled) stop();
        else relayUnlisten = stop;
      }).catch(() => undefined);
    }
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      unlisten?.();
      relayUnlisten?.();
      window.clearInterval(timer);
    };
  }, [anyShown, enabled, showClaude, showCodex, showDsh, showKimi, showZcode, showAntigravity, showRelay]);

  return useMemo(() => ({
    ...usages,
    claude: enabled && showClaude ? usages.claude : null,
    codex: enabled && showCodex ? usages.codex : null,
    dsh: enabled && showDsh ? usages.dsh : null,
    dshProblem: enabled && showDsh ? usages.dshProblem : null,
    kimi: enabled && showKimi ? usages.kimi : null,
    zcode: enabled && showZcode ? usages.zcode : null,
    antigravity: enabled && showAntigravity ? usages.antigravity ?? EMPTY_ANTIGRAVITY_USAGE : null,
    relay: enabled && showRelay ? usages.relay : null,
    plugins: enabled ? Object.entries(plugins.live).flatMap(([id, live]) => plugins.registry.installed[id]?.enabled && live.status === "running" ? live.quota.map((q) => ({ ...q, id: `${id}/${q.id}` })) : []) : [],
  }), [enabled, usages, showClaude, showCodex, showDsh, showKimi, showZcode, showAntigravity, showRelay, plugins]);
}
