import type { IslandSettings } from "../../features/appearance/types";

export type UnseenMessageState = {
  latestReceivedAt: number;
  hasUnseenMessages: boolean;
};

/** Kept only in this window's memory, never in the saved message list. */
export const INITIAL_UNSEEN_MESSAGES: UnseenMessageState = { latestReceivedAt: 0, hasUnseenMessages: false };

export function noteMessageArrival(state: UnseenMessageState, receivedAt: number | null): UnseenMessageState {
  if (receivedAt === null || !(receivedAt > state.latestReceivedAt)) return state;
  return { latestReceivedAt: receivedAt, hasUnseenMessages: true };
}

/** Remember the time even after viewing: a held preview or a detail update is not a new message. */
export function viewMessages(state: UnseenMessageState): UnseenMessageState {
  return state.hasUnseenMessages ? { ...state, hasUnseenMessages: false } : state;
}

export function breathesTuckedLine(settings: Pick<IslandSettings, "breatheTuckedLineForUnseen" | "tuckStyle">,
  isTucked: boolean, hasUnseenMessages: boolean, gameHolds: boolean): boolean {
  return settings.breatheTuckedLineForUnseen && settings.tuckStyle === "line" && isTucked && hasUnseenMessages && !gameHolds;
}
