import type { IslandSettings, CollapsedItem } from "../../features/appearance/types";
import type { AgentVisualState } from "../../features/agent-status/status";
import type { TodoTimer } from "../../features/todos/timer";

type Activity = {
  agentVisualState: AgentVisualState;
  activeAgentSessionCount: number;
  collapsedItem: CollapsedItem | null;
  /** A media session is playing, or stopped within the grace period (musicGrace.ts). */
  songPlaying: boolean;
  activeTodoId: string | null;
  timer: TodoTimer | null;
  hasUnseenMessages: boolean;
};
type KeepVisibleSettings = Pick<IslandSettings, "keepVisibleWhileAgentRunning" | "keepVisibleWhileLyrics"
  | "keepVisibleWhileTodoRunning" | "keepVisibleWhileUnseenMessages" | "neverAutoTuck" | "showCollapsedText" | "todoEnabled">;
export type KeepVisibleReason = "keep_visible_agent" | "keep_visible_music" | "keep_visible_todo" | "keep_visible_unseen_message";

/** Activities hold idle tucking; unseen messages also hold browser auto-tuck. */
export function keepIslandVisible(settings: KeepVisibleSettings, activity: Activity, now: number, gameHolds = false): boolean {
  return keepVisibleReason(settings, activity, now, gameHolds) !== null;
}

export function keepVisibleReason(settings: KeepVisibleSettings, activity: Activity, now: number, gameHolds = false): KeepVisibleReason | null {
  // Give this reason priority even when another activity holds the island: only unseen
  // messages also override browser auto-tuck, and only outside game mode.
  if (settings.keepVisibleWhileUnseenMessages && !settings.neverAutoTuck && activity.hasUnseenMessages && !gameHolds) {
    return "keep_visible_unseen_message";
  }
  const agentRunning = activity.agentVisualState === "running"
    || (activity.agentVisualState === "waiting" && activity.activeAgentSessionCount > 0);
  if (settings.keepVisibleWhileAgentRunning && agentRunning) return "keep_visible_agent";
  // Any playing media session holds it, with or without lyrics and whatever the collapsed text
  // shows (issue #117). `songPlaying` already includes the short grace after a pause or track change.
  if (settings.keepVisibleWhileLyrics && activity.songPlaying) return "keep_visible_music";
  if (settings.keepVisibleWhileTodoRunning && settings.todoEnabled && (activity.activeTodoId || (activity.timer && activity.timer.endsAt > now))) {
    return "keep_visible_todo";
  }
  return null;
}

/**
 * When `keepIslandVisible` can next change by itself, with nothing else re-rendering: a
 * todo timer that holds the island stops holding it once it runs out. Null when only
 * outside changes (agent, song, settings) can change the answer.
 */
export function keepVisibleChangesAt(settings: KeepVisibleSettings, activity: Activity, now: number): number | null {
  const timer = activity.timer;
  if (!settings.keepVisibleWhileTodoRunning || !settings.todoEnabled || activity.activeTodoId || !timer) return null;
  return timer.endsAt > now ? timer.endsAt : null;
}
