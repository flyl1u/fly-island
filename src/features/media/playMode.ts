import type { MediaRepeatMode, MediaState } from "./api";

/** How the list plays, chosen from one menu in place of separate shuffle and repeat buttons. */
export type PlayMode = "order" | "list" | "track" | "shuffle";

/** The menu's order. */
export const PLAY_MODES: readonly PlayMode[] = ["order", "list", "track", "shuffle"];

type ModeState = Pick<MediaState, "shuffleActive" | "repeatMode" | "canShuffle" | "canRepeat">;

/** The order media_cycle_repeat steps through (Rust: media_control/session.rs, run_cycle_repeat). */
const REPEAT_CYCLE: MediaRepeatMode[] = ["none", "list", "track"];

export function playModeOf(state: ModeState): PlayMode {
  if (state.shuffleActive === true) return "shuffle";
  if (state.repeatMode === "track") return "track";
  if (state.repeatMode === "list") return "list";
  return "order";
}

/** Whether the player lets the island reach a mode: repeat modes need repeat, shuffle needs shuffle. */
export function isPlayModeAvailable(state: ModeState, mode: PlayMode): boolean {
  if (mode === "shuffle") return state.canShuffle;
  // In order is shuffle off and repeat off; without repeat it can still turn shuffle off.
  if (mode === "order") return state.canRepeat || (state.canShuffle && state.shuffleActive === true);
  return state.canRepeat;
}

/** The shuffle and repeat a mode stands for; shuffle keeps going round the list. */
export function playModeTarget(mode: PlayMode, state: ModeState) {
  const repeatMode: MediaRepeatMode = !state.canRepeat ? state.repeatMode
    : mode === "track" ? "track"
      : mode === "order" ? "none"
        : "list";
  return { shuffleActive: mode === "shuffle", repeatMode };
}

/** How to get there with the two commands the player offers: a shuffle toggle and repeat steps. */
export function playModeSteps(state: ModeState, mode: PlayMode) {
  const target = playModeTarget(mode, state);
  const from = REPEAT_CYCLE.indexOf(state.repeatMode);
  const to = REPEAT_CYCLE.indexOf(target.repeatMode);
  return {
    toggleShuffle: (state.shuffleActive === true) !== target.shuffleActive,
    repeatSteps: from < 0 || to < 0 || !state.canRepeat ? 0 : (to - from + REPEAT_CYCLE.length) % REPEAT_CYCLE.length,
    target,
  };
}
