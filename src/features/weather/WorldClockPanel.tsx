import { useEffect, useRef, useState } from "react";
import { Globe, Moon, Pin, SlidersHorizontal, Sun } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { formatClock } from "./model";
import { cityLabelForTimeZone } from "./timeZones";
import { setClockWeatherSettings, useClockWeather } from "./useClockWeather";
import { useMinuteNow } from "./useMinuteNow";
import {
  formatLocalDate,
  formatRelativeOffset,
  formatUtcOffset,
  getLocalTimeZone,
  getUtcOffsetMinutes,
  getWorldClockReading,
  pinWorldClock,
  type WorldClockReading,
} from "./worldClock";
import "./WorldClockPanel.css";

function relativeDayLabel(dayOffset: number, text: { today: string; yesterday: string; tomorrow: string }): string {
  if (dayOffset === 0) return text.today;
  if (dayOffset === -1) return text.yesterday;
  if (dayOffset === 1) return text.tomorrow;
  return dayOffset > 0 ? `+${dayOffset}d` : `${dayOffset}d`;
}

function WorldClockRow({
  reading,
  pinned,
  onPin,
}: {
  reading: WorldClockReading;
  pinned: boolean;
  onPin: () => void;
}) {
  const t = useTranslation().worldClock;
  const dayText = relativeDayLabel(reading.dayOffset, t);
  const diffText = formatRelativeOffset(reading.diffMinutes, t.sameAsLocal);
  const DayIcon = reading.isDaytime ? Sun : Moon;

  return (
    <li className="world-clock-row-item">
      <button
        type="button"
        className={`world-clock-row${pinned ? " world-clock-row--pinned" : ""}`}
        aria-label={pinned ? `${reading.label} ${reading.time} · ${t.pinnedBadge}` : t.pinAction(reading.label)}
        aria-pressed={pinned}
        onClick={onPin}
      >
        <span className="world-clock-row__info">
          <span className="world-clock-row__head">
            <span className="world-clock-row__label">{reading.label}</span>
            {pinned ? (
              <span className="world-clock-row__badge">
                <span className="world-clock-row__pin-dot" aria-hidden="true" />
                {t.pinnedBadge}
              </span>
            ) : (
              <span className="world-clock-row__pin-hint" aria-hidden="true">
                <Pin size={11} strokeWidth={1.8} />
                {t.pinHint}
              </span>
            )}
          </span>
          <span className="world-clock-row__meta">
            <span className={reading.dayOffset !== 0 ? "world-clock-row__day--shifted" : undefined}>{dayText}</span>
            <span className="world-clock-row__dot" aria-hidden="true">·</span>
            <span>{diffText}</span>
            <span className="world-clock-row__dot" aria-hidden="true">·</span>
            <span>{reading.utcOffset}</span>
          </span>
        </span>
        <span className="world-clock-row__clock">
          <DayIcon
            className={`world-clock-row__icon world-clock-row__icon--${reading.isDaytime ? "day" : "night"}`}
            size={14}
            strokeWidth={1.7}
            aria-label={reading.isDaytime ? t.daytime : t.nighttime}
          />
          <time className="world-clock-row__time">{reading.time}</time>
        </span>
      </button>
    </li>
  );
}

/** The island's expanded world clock page: local clock hero + up to 5 world time zones with one-click pinning. */
export function WorldClockPanel({
  isOpen,
  onOpenSettings,
}: {
  isOpen: boolean;
  onOpenSettings: () => void;
}) {
  const { settings } = useClockWeather();
  const now = useMinuteNow(isOpen);
  const t = useTranslation();
  const text = t.worldClock;
  const { locale } = useLocale();
  const [feedback, setFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef(0);

  useEffect(() => () => { window.clearTimeout(feedbackTimerRef.current); }, []);

  const localZone = getLocalTimeZone();
  const localTime = formatClock(now);
  const localDate = formatLocalDate(now, t.localeTag, localZone);
  const localCity = cityLabelForTimeZone(localZone, locale);
  const localUtc = formatUtcOffset(getUtcOffsetMinutes(now, localZone));
  const readings = settings.worldClocks.map((item) => getWorldClockReading(item, now, localZone));

  const handlePin = (item: WorldClockReading, index: number) => {
    if (index === 0 && settings.showSecondaryClock) return;
    const next = pinWorldClock(settings.worldClocks, item.id);
    if (setClockWeatherSettings({ worldClocks: next, showSecondaryClock: true })) {
      window.clearTimeout(feedbackTimerRef.current);
      setFeedback(text.pinnedFeedback(item.label));
      feedbackTimerRef.current = window.setTimeout(() => setFeedback(null), 2200);
    }
  };

  return (
    <div className="world-clock-panel" role="region" aria-label={text.title}>
      <section className="world-clock-panel__hero">
        <div className="world-clock-panel__local">
          <time className="world-clock-panel__local-time">{localTime}</time>
          <div className="world-clock-panel__local-meta">
            <span className="world-clock-panel__local-date">{localDate}</span>
            <span className="world-clock-panel__local-zone" title={`${localCity} · ${localZone} · ${localUtc}`}>
              {`${text.local} · ${localCity} · ${localUtc}`}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="world-clock-panel__manage"
          onClick={onOpenSettings}
          aria-label={text.manage}
        >
          <SlidersHorizontal size={12} strokeWidth={1.75} aria-hidden="true" />
          <span>{text.manage}</span>
        </button>
      </section>

      <div className="world-clock-panel__body">
        {readings.length === 0 ? (
          <div className="world-clock-panel__empty">
            <Globe className="world-clock-panel__empty-icon" size={20} strokeWidth={1.5} aria-hidden="true" />
            <p className="world-clock-panel__empty-text">{text.emptyHint}</p>
            <button type="button" className="world-clock-panel__add-btn" onClick={onOpenSettings}>
              {text.addAction}
            </button>
          </div>
        ) : (
          <ul className="world-clock-panel__list">
            {readings.map((reading, index) => (
              <WorldClockRow
                key={reading.id}
                reading={reading}
                pinned={index === 0 && settings.showSecondaryClock}
                onPin={() => handlePin(reading, index)}
              />
            ))}
          </ul>
        )}
        <span className="world-clock-panel__sr-status" role="status" aria-live="polite">
          {feedback ?? ""}
        </span>
      </div>
    </div>
  );
}
