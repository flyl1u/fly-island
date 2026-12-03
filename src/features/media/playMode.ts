import type { MediaState, PlayModeChange } from "./api";

/** How the list plays, chosen from one menu in place of separate shuffle and repeat buttons. */
export type PlayMode = "order" | "list" | "track" | "shuffle";

/** The menu's order. */
export const PLAY_MODES: readonly PlayMode[] = ["order", "list", "track", "shuffle"];

type ModeState = Pick<MediaState, "shuffleActive" | "repeatMode" | "canShuffle" | "canRepeat">;

export function playModeOf(state: ModeState): PlayMode {
  if (state.shuffleActive === true) return "shuffle";
  if (state.repeatMode === "track") return "track";
  if (state.repeatMode === "list") return "list";
  return "order";
}

/** Whether the player lets the island reach a mode: repeat modes need repeat, shuffle needs shuffle. */
export function isPlayModeAvailable(state: ModeState, mode: PlayMode): boolean {
  if (mode === "shuffle") return state.canShuffle;
  if (state.shuffleActive === true && !state.canShuffle) return false;
  // With only shuffle control, turning it off reveals the player's existing repeat mode.
  return state.canRepeat || (state.canShuffle && state.shuffleActive === true
    && mode === playModeOf({ ...state, shuffleActive: false }));
}

/** Send absolute values even when the player's current mode is unknown. */
export function playModeChange(state: ModeState, mode: PlayMode): PlayModeChange {
  if (!isPlayModeAvailable(state, mode)) return {};
  const shuffle = mode === "shuffle";
  const repeat = mode === "track" ? "track" : mode === "order" ? "none" : "list";
  const change: PlayModeChange = {};
  if (state.canShuffle && state.shuffleActive !== shuffle) change.shuffle = shuffle;
  if (state.canRepeat && state.repeatMode !== repeat) change.repeat = repeat;
  return change;
}
