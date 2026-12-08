import { Droplets, Shirt, Sun, Sunrise, Umbrella, Wind } from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  FORECAST_DAYS, RAIN_PROBABILITY, adviceLevel, adviceNotes, clockTime, colderOrWarmer, dayLabel, uvLevel,
  type ForecastDay, type WeatherForecast,
} from "./forecast";
import { formatTemperature, weatherCondition } from "./model";
import { WeatherIcon } from "./WeatherIcon";
import "./ForecastPanel.css";

const degrees = (value: number) => formatTemperature(value).replace("°", "");

/** Continuous cold-to-warm scale: cool blue through soft warm yellow to coral orange. */
function barInk(warmth: number): string {
  const t = Math.max(0, Math.min(1, warmth));
  const cold = [96, 175, 255];
  const mid = [251, 207, 92];
  const warm = [251, 140, 68];
  const from = t < 0.5 ? cold : mid;
  const to = t < 0.5 ? mid : warm;
  const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const channels = [0, 1, 2].map((i) => Math.round(from[i] + (to[i] - from[i]) * k));
  return `rgb(${channels.join(", ")})`;
}

/** Where a day's low-to-high stretch sits on the whole fortnight's scale, shaded from its own low to high. */
function barSpan(day: ForecastDay, overallMin: number, overallMax: number) {
  const total = Math.max(1, overallMax - overallMin);
  const width = Math.max(8, ((day.max - day.min) / total) * 100);
  const left = Math.max(0, Math.min(100 - width, ((day.min - overallMin) / total) * 100));
  const minWarmth = (day.min - overallMin) / total;
  const maxWarmth = (day.max - overallMin) / total;
  return {
    left: `${left}%`,
    width: `${width}%`,
    background: `linear-gradient(90deg, ${barInk(minWarmth)}, ${barInk(maxWarmth)})`,
  };
}

function joinAdvice(parts: string[], localeTag: string): string {
  return parts.join(localeTag.startsWith("zh") ? "，" : ". ");
}

type ForecastDayRowProps = {
  day: ForecastDay;
  index: number;
  localeTag: string;
  overallMin: number;
  overallMax: number;
  /** The reading now, marked on today's bar; null for the other days. */
  now: number | null;
};

/** One listed day: its name, the weather, the chance of rain, and its low and high on a common scale. */
function ForecastDayRow({ day, index, localeTag, overallMin, overallMax, now }: ForecastDayRowProps) {
  const t = useTranslation();
  const text = t.forecast;
  const conditions = t.settings.plugins.clockWeather.conditions;
  const label = dayLabel(day.date, index, localeTag);
  const condition = conditions[weatherCondition(day.code)];
  const notes = adviceNotes(day);
  const advice = joinAdvice([text.clothing[adviceLevel(day)], ...notes.map((note) => text.clothingNotes[note])], localeTag);
  const dayName = label.relative === "today" ? text.today : label.relative === "tomorrow" ? text.tomorrow : label.weekday;
  const summary = text.daySummary(dayName, label.monthDay, condition, degrees(day.min), degrees(day.max), advice);
  const total = Math.max(1, overallMax - overallMin);
  const dotAt = now === null ? null : Math.max(2, Math.min(98, ((now - overallMin) / total) * 100));
  return (
    <li className="forecast-day" title={summary} aria-label={summary}>
      <span className="forecast-day__date">
        <span className="forecast-day__name">{dayName}</span>
        <span className="forecast-day__month-day">{label.monthDay}</span>
      </span>
      <WeatherIcon code={day.code} size={20} />
      <span className="forecast-day__condition">{condition}</span>
      <span className="forecast-day__precip" data-wet={day.precipitationProbability >= RAIN_PROBABILITY ? "" : undefined}>
        {day.precipitationProbability >= 5 ? `${Math.round(day.precipitationProbability)}%` : ""}
      </span>
      <span className="forecast-day__low">{degrees(day.min)}°</span>
      <span className="forecast-day__bar" aria-hidden="true">
        <span className="forecast-day__bar-fill" style={barSpan(day, overallMin, overallMax)} />
        {dotAt !== null && <span className="forecast-day__bar-dot" style={{ left: `${dotAt}%` }} />}
      </span>
      <span className="forecast-day__high">{degrees(day.max)}°</span>
    </li>
  );
}

/** The island's weather page: now, what to wear, and the next two weeks straight on the island. */
export function ForecastPanel({ forecast }: { forecast: WeatherForecast | null }) {
  const t = useTranslation();
  const text = t.forecast;
  const conditions = t.settings.plugins.clockWeather.conditions;

  if (!forecast) {
    return <div className="forecast-panel forecast-panel--empty" role="status">{text.unavailable}</div>;
  }

  const { current, daily } = forecast;
  const shown = daily.slice(0, FORECAST_DAYS);
  const today = daily[0];
  const trend = colderOrWarmer(daily);
  const level = today ? adviceLevel(today) : "mild";
  const notes = today ? adviceNotes(today) : [];
  const advice = joinAdvice([text.clothing[level], ...notes.map((note) => text.clothingNotes[note])], t.localeTag);
  const uv = today ? today.uvMax : 0;
  const sunrise = today?.sunrise ? clockTime(today.sunrise) : "—";
  const sunset = today?.sunset ? clockTime(today.sunset) : "—";
  const sunWindowLabel = `${text.sunrise(sunrise)} · ${text.sunset(sunset)}`;
  const todayPrecip = today ? Math.round(today.precipitationProbability) : 0;
  const feelsLine = today
    ? `${degrees(today.min)}° / ${degrees(today.max)}° · ${text.feelsLike(degrees(current.feelsLike))}`
    : text.feelsLike(degrees(current.feelsLike));
  // One scale for every row, so the bars can be compared down the list instead of each one filling its own width.
  const overallMin = shown.length ? Math.min(...shown.map((day) => day.min)) : 0;
  const overallMax = shown.length ? Math.max(...shown.map((day) => day.max)) : 0;

  return (
    <div className="forecast-panel" role="region" aria-label={text.title}>
      <section className="forecast-panel__now">
        <div className="forecast-panel__hero">
          <div className="forecast-panel__headline">
            <WeatherIcon code={current.code} size={38} />
            <span className="forecast-panel__temperature">{formatTemperature(current.temperature)}</span>
            <div className="forecast-panel__summary">
              <span className="forecast-panel__condition">{conditions[weatherCondition(current.code)]}</span>
              <span className="forecast-panel__subline">{feelsLine}</span>
            </div>
          </div>
          {trend && (
            <span className="forecast-panel__trend" data-warmer={trend.warmer ? "" : undefined}>
              {trend.warmer ? text.trendWarmer(trend.delta) : text.trendColder(trend.delta)}
            </span>
          )}
        </div>
        <div className="forecast-panel__metrics">
          <span className="forecast-panel__metric">
            <Droplets size={13} strokeWidth={1.8} aria-hidden="true" />
            {text.humidity(Math.round(current.humidity))}
          </span>
          <span className="forecast-panel__metric">
            <Wind size={13} strokeWidth={1.8} aria-hidden="true" />
            {text.wind(Math.round(current.windSpeed))}
          </span>
          <span className="forecast-panel__metric">
            <Sun size={13} strokeWidth={1.8} aria-hidden="true" />
            {text.uv(today ? today.uvMax.toFixed(1) : "—", text.uvLevels[uvLevel(uv)])}
          </span>
          <span className="forecast-panel__metric" title={sunWindowLabel} aria-label={sunWindowLabel}>
            <Sunrise size={13} strokeWidth={1.8} aria-hidden="true" />
            {`${sunrise} – ${sunset}`}
          </span>
          {todayPrecip > 0 && (
            <span className="forecast-panel__metric">
              <Umbrella size={13} strokeWidth={1.8} aria-hidden="true" />
              {text.precipitation(todayPrecip)}
            </span>
          )}
        </div>
        <p className="forecast-panel__advice">
          <Shirt className="forecast-panel__advice-icon" size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>{advice}</span>
        </p>
      </section>
      <div className="forecast-panel__scroll">
        <ul className="forecast-panel__days">
          {shown.map((day, index) => (
            <ForecastDayRow
              key={day.date}
              day={day}
              index={index}
              localeTag={t.localeTag}
              overallMin={overallMin}
              overallMax={overallMax}
              now={index === 0 ? current.temperature : null}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}
