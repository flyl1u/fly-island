import { useTranslation } from "../../i18n";
import { formatClock } from "./model";
import { useMinuteNow } from "./useMinuteNow";
import { getWorldClockReading, type WorldClockItem } from "./worldClock";
import "./CollapsedClock.css";

/** Ticks at the next whole minute; no ticking state is lifted to the island window. */
export function CollapsedClock({
  active,
  secondary = null,
  now: externalNow,
}: {
  active: boolean;
  secondary?: WorldClockItem | null;
  now?: Date;
}) {
  const tickedNow = useMinuteNow(active && externalNow === undefined);
  const now = externalNow ?? tickedNow;
  const time = formatClock(now);
  const t = useTranslation().settings.plugins.clockWeather;

  if (!secondary) {
    return <time className="collapsed-clock" aria-label={t.timeLabel(time)}>{time}</time>;
  }

  const reading = getWorldClockReading(secondary, now);
  const dayBadge = reading.dayOffset > 0 ? `+${reading.dayOffset}` : reading.dayOffset < 0 ? String(reading.dayOffset) : null;

  return (
    <span className="collapsed-clock-group">
      <time className="collapsed-clock">{time}</time>
      <span className="collapsed-clock__sep" aria-hidden="true">·</span>
      <span className="collapsed-clock__secondary">
        <span className="collapsed-clock__label">{reading.label}</span>
        <time className="collapsed-clock__secondary-time">{reading.time}</time>
        {dayBadge && <span className="collapsed-clock__day-badge">{dayBadge}</span>}
      </span>
    </span>
  );
}
