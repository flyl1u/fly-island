import { useCallback, useEffect, useRef, useState } from "react";
import { isIslandMoving } from "../../lib/islandMotion";
import { getAgentStatus, type AgentStatusSnapshot } from "./api";
import { DEFAULT_AGENT_STATUS, listAgentStatuses } from "./status";

/**
 * Polls agent status and keeps the previous snapshot when nothing the island renders has changed.
 * With `enabled` false (the status light switched off) it stops polling and reports idle.
 */
export function useAgentStatus(enabled = true) {
  const [agentStatus, setAgentStatus] =
    useState<AgentStatusSnapshot>(DEFAULT_AGENT_STATUS);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const isRefreshingAgentStatus = useRef(false);

  const refreshAgentStatus = useCallback(async () => {
    if (!enabledRef.current || isRefreshingAgentStatus.current) {
      return;
    }

    isRefreshingAgentStatus.current = true;
    try {
      const snapshot = await getAgentStatus();
      if (!enabledRef.current) return;
      setAgentStatus((currentState) => {
        const current = listAgentStatuses(currentState);
        const next = listAgentStatuses(snapshot);
        const unchanged =
          currentState.statusPath === snapshot.statusPath &&
          current.length === next.length &&
          next.every((entry, index) =>
            current[index].key === entry.key &&
            current[index].label === entry.label &&
            current[index].status.phase === entry.status.phase &&
            current[index].status.taskId === entry.status.taskId &&
            current[index].status.title === entry.status.title,
          );
        return unchanged ? currentState : snapshot;
      });
    } catch (error) {
      console.error("Failed to read agent status", error);
      if (enabledRef.current) setAgentStatus(DEFAULT_AGENT_STATUS);
    } finally {
      isRefreshingAgentStatus.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setAgentStatus(DEFAULT_AGENT_STATUS);
      return;
    }

    void refreshAgentStatus();

    const interval = window.setInterval(() => {
      // A change waits out the island's motion (islandMotion.ts): it re-renders the whole island.
      if (!document.hidden && !isIslandMoving()) void refreshAgentStatus();
    }, 200);
    const onVisibility = () => {
      if (!document.hidden && !isIslandMoving()) void refreshAgentStatus();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, refreshAgentStatus]);

  return agentStatus;
}
