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
  if (mode === "shuffle") {
    // Do not send repeat="list" after shuffle=true: players with 4 mutually-exclusive modes
    // (such as NetEase Cloud Music and QQ Music) treat AutoRepeatMode=List as leaving shuffle.
    return state.canShuffle && state.shuffleActive !== true ? { shuffle: true } : {};
  }
  const repeat = mode === "track" ? "track" : mode === "order" ? "none" : "list";
  const change: PlayModeChange = {};
  if (state.canShuffle && state.shuffleActive !== false) change.shuffle = false;
  // When leaving shuffle (or unknown), always send repeat too: some players reset repeat to
  // "none" when shuffle turns off even if SMTC previously reported repeatMode="list".
  if (state.canRepeat && (state.repeatMode !== repeat || change.shuffle !== undefined)) {
    change.repeat = repeat;
  }
  return change;
}
