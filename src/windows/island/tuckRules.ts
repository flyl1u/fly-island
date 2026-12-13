import type { TuckSource } from "./browserTuck";
import type { KeepVisibleReason } from "./keepVisible";

/**
 * When the island comes out of, or goes back to, the top edge by itself. Pure, so the
 * rules can be tested apart from the hooks that apply them (useIslandTucking).
 *
 * "Stay visible while…" (keepVisible) is about automatic tucking only: it never undoes a
 * tuck the user asked for (minimize, drag to the edge) or one game mode made.
 */
export type TuckState = {
  isTucked: boolean;
  /** Out on a peek (hover or a message) and due to slide back once it ends. */
  isPeeking: boolean;
  tuckSource: TuckSource | null;
  holdReason: KeepVisibleReason | null;
  browserActive: boolean;
  hasMessagePreview: boolean;
  /** A settings preview drives the island; nothing else moves it meanwhile. */
  isPreviewing: boolean;
  /** Game mode is holding the island back (quiet) or tucked (tuck). */
  gameHolds: boolean;
};

function holdsAutoTuck(state: TuckState): boolean {
  if (state.holdReason === null) return false;
  if (state.holdReason === "keep_visible_unseen_message") {
    return !state.gameHolds && (state.tuckSource === "idle" || (state.tuckSource === "browser" && state.browserActive));
  }
  return state.tuckSource === "idle";
}

/**
 * Brings an island that tucked itself back out once something it should stay visible for
 * starts (a song with lyrics, an agent, a todo timer). Without this a switch like "Lyrics are
 * showing" only stopped the next tuck, and an island that had already tucked while nothing
 * played stayed a line through the whole song.
 */
export function revealsForKeepVisible(state: TuckState): boolean {
  return state.isTucked && holdsAutoTuck(state) && (!state.browserActive || state.holdReason === "keep_visible_unseen_message")
    && !state.isPreviewing && !state.gameHolds;
}

/**
 * Whether a peeking island slides back now that the peek is over. A message preview holds
 * it; and an island that tucked itself does not tuck again while it should stay visible.
 */
export function retractsPeek(state: TuckState): boolean {
  if (!state.isPeeking || state.hasMessagePreview || state.isPreviewing) return false;
  return !holdsAutoTuck(state);
}

/** Why the island would tuck by itself. Minimize button and right click are the user's own and not listed. */
export type AutoTuckReason = "idle_timer" | "game_mode" | "browser";

export type AutoTuckSettings = {
  neverAutoTuck: boolean;
  autoTuck: boolean;
  gameAutoTuck: boolean;
  browserAutoTuck?: boolean;
};

/**
 * The one place every automatic tuck asks. "Never tuck by itself" (neverAutoTuck) beats all
 * the reasons: only the minus button or a right click tucks then. Otherwise each reason follows
 * its own setting.
 */
export function canAutoTuck(settings: AutoTuckSettings, reason: AutoTuckReason): boolean {
  if (settings.neverAutoTuck) return false;
  switch (reason) {
    case "idle_timer": return settings.autoTuck;
    case "game_mode": return settings.gameAutoTuck;
    case "browser": return settings.browserAutoTuck === true;
  }
}

/** An idle tuck or its temporary peek stops belonging to the timer as soon as it is disabled. */
export function releasesIdleTuck(settings: AutoTuckSettings, source: string | null): boolean {
  return source === "idle" && !canAutoTuck(settings, "idle_timer");
}

/** A right click on the collapsed island, not yet tucked, tucks it like the minus button does. */
export function rightClickTucks(mode: "collapsed" | "expanded", isTucked: boolean): boolean {
  return mode === "collapsed" && !isTucked;
}
