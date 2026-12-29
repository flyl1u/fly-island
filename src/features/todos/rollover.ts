import { getLocalDateString } from "../../utils/date.ts";
import { isDateString } from "./schedule.ts";

/** YYYY-MM-DD dates roll over only when the local day moves forward. */
export function shouldRollover(currentTodoDate: string, today: string) {
  return today > currentTodoDate && isDateString(currentTodoDate) && isDateString(today);
}

const CORRECTION_MS = 5 * 60_000;
const SETTLE_MS = 60_000;
export const ROLLOVER_POLL_MS = 30_000;

/** A clock jump and a suspended monotonic clock can both put wall time ahead. */
export function createRolloverClock() {
  let origin: number | undefined;
  let previousDay: string | undefined;
  let previousElapsed: number | undefined;
  let pending: { origin: number; since: number; paused: boolean } | undefined;
  return (currentTodoDate: string, now: number, elapsed: number) => {
    const observed = now - elapsed;
    origin ??= observed;
    // A wake-up may deliver the interval before a full interval has ticked on
    // the monotonic clock. Leave a margin for normal timer jitter.
    const paused = previousElapsed !== undefined && elapsed - previousElapsed < ROLLOVER_POLL_MS - 1_000;
    previousElapsed = elapsed;
    const today = getLocalDateString(new Date(now));
    // Project elapsed time into the current time zone, including DST and travel.
    const ahead = observed - origin;
    if (ahead > CORRECTION_MS && today > getLocalDateString(new Date(origin + elapsed))) {
      if (!pending || Math.abs(observed - pending.origin) > 1_000) {
        pending = { origin: observed, since: elapsed, paused };
      }
      // Wait for both clocks to advance together after sleep. A multi-day jump
      // during active polling has no evidence of sleep and stays untrusted.
      if (elapsed - pending.since < SETTLE_MS || (ahead >= 86_400_000 && !pending.paused)) {
        return { nextDate: null, restored: false };
      }
    }
    pending = undefined;
    if (today >= currentTodoDate) origin = observed;
    const restored = previousDay !== undefined && previousDay < currentTodoDate && today === currentTodoDate;
    previousDay = today;
    return { nextDate: shouldRollover(currentTodoDate, today) ? today : null, restored };
  };
}
