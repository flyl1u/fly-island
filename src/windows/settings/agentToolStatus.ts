import type { AgentSessionSummary, AgentTaskStatus, HookInstallState, WorkbuddyState } from "../../features/agent-status/api";
import { isSessionRunning } from "../../features/agent-status/sessionList.ts";
import { isAgentAttentionPhase } from "../../features/agent-status/status.ts";
import type { PluginsSnapshot } from "../../features/plugins/api";
import type { ToolBadge } from "./AgentToolCard";

/** Do not confuse an installed hook, a running plugin process or an idle session with AI work. */
export function toolBadge({ sessions = [], status, hook, workbuddy, live }: {
  sessions?: readonly AgentSessionSummary[]; status?: AgentTaskStatus; hook?: HookInstallState;
  workbuddy?: WorkbuddyState; live?: PluginsSnapshot["live"][string];
}): ToolBadge | undefined {
  if (workbuddy?.status === "loginRequired") return "expired";
  if (status && isAgentAttentionPhase(status.phase)) return "interrupted";
  if (live?.status === "failed" || live?.status === "restarting") return "interrupted";
  if (status?.phase === "running" || sessions.some(isSessionRunning) ||
    (live?.status === "running" && live.sessions.some((session) => session.status === "running"))) return "running";
  const newest = sessions.reduce<AgentSessionSummary | undefined>((latest, session) =>
    !latest || latest.updatedAt < session.updatedAt ? session : latest, undefined);
  if (newest && !newest.closed && isAgentAttentionPhase(newest.phase)) return "interrupted";
  if (hook === "notInstalled" || workbuddy?.status === "signedOut") return "disconnected";
  return undefined;
}
