import type { CSSProperties } from "react";
import { useTranslation } from "../../i18n";
import { useCountdown } from "../../lib/useCountdown";
import { countdownDeadline, countdownPhase, snapshot } from "./schedule.ts";
import { useWorkCountdown } from "./useWorkCountdown.ts";
import "./OffWorkCountdownPanel.css";

function clock(seconds: number): string {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${part(Math.floor(seconds / 3600))}:${part(Math.floor(seconds / 60) % 60)}:${part(seconds % 60)}`;
}

/** The plugin's own page, laid out like the island's other single-card panels. */
export function OffWorkCountdownPanel({ isOpen = true }: { isOpen?: boolean } = {}) {
  const t = useTranslation();
  const text = t.offWorkCountdown;
  const { settings, now } = useWorkCountdown(isOpen);
  const phase = countdownPhase(now, settings);
  const seconds = useCountdown(countdownDeadline(now, settings, phase), isOpen);
  const info = snapshot(now, settings);
  const headline = phase === "lunch" ? text.lunchTitle
    : phase === "afterWork" ? text.afterWorkTitle
    : phase === "rest" ? text.restTitle
    : text.title;

  const holidayName = text.holidayNames[info.nextHoliday?.name ?? ""] ?? info.nextHoliday?.name ?? "";
  const holiday = info.daysToHoliday === null
    ? text.holidayNone
    : info.daysToHoliday === 0
      ? text.holidayToday(holidayName)
      : `${holidayName} ${text.days(info.daysToHoliday)}`.trim();

  return (
    <section className="off-work-countdown" aria-label={text.title}>
      <div className="off-work-countdown__card">
        <div className="off-work-countdown__head">
          <p className="off-work-countdown__headline">{headline}</p>
          <p className="off-work-countdown__clock" aria-live="off">{clock(seconds)}</p>
        </div>
        <div className="off-work-countdown__rows">
          <div className="off-work-countdown__row">
            <span className="off-work-countdown__label">{text.payday}</span>
            <span className="off-work-countdown__value">{info.daysToPayday === 0 ? text.paydayToday : text.days(info.daysToPayday)}</span>
          </div>
          <div className="off-work-countdown__row">
            <span className="off-work-countdown__label">{text.weekend}</span>
            <span className="off-work-countdown__value">{info.daysToWeekend === 0 ? text.weekendToday : text.days(info.daysToWeekend)}</span>
          </div>
          <div className="off-work-countdown__row">
            <span className="off-work-countdown__label">{text.holiday}</span>
            <span className="off-work-countdown__value">{holiday}</span>
          </div>
        </div>
        {settings.salaryEnabled && info.earnedToday > 0 && (
          <p className="off-work-countdown__earned"
            style={{ "--earned-font-size": `${settings.earnedFontSize}px` } as CSSProperties}>
            {text.earned(info.earnedToday.toFixed(2))}
          </p>
        )}
      </div>
    </section>
  );
}
