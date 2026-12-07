import { Droplets, Shirt, Sunrise, Sunset } from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  FORECAST_DAYS, RAIN_PROBABILITY, adviceLevel, adviceNotes, clockTime, colderOrWarmer, dayLabel, uvLevel,
  type ForecastDay, type WeatherForecast,
} from "./forecast";
import { formatTemperature, weatherCondition } from "./model";
import { WeatherIcon } from "./WeatherIcon";
import "./ForecastPanel.css";

const degrees = (value: number) => formatTemperature(value).replace("°", "");

/** The fortnight's coldest stretches lean blue and its warmest orange, passing through white rather
    than through green, so a row reads as cold or warm without a rainbow in between. */
function barInk(warmth: number): string {
  const t = Math.max(0, Math.min(1, warmth));
  const cold = [96, 165, 250];
  const mid = [255, 214, 102];
  const warm = [255, 140, 60];
  const from = t < 0.5 ? cold : mid;
  const to = t < 0.5 ? mid : warm;
  const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const channels = [0, 1, 2].map((i) => Math.round(from[i] + (to[i] - from[i]) * k));
  return `rgb(${channels.join(" ")})`;
}

/** Where a day's low-to-high stretch sits on the whole fortnight's scale, the way a phone draws it. */
function barSpan(day: ForecastDay, overallMin: number, overallMax: number) {
  const total = Math.max(1, overallMax - overallMin);
  const width = Math.max(8, ((day.max - day.min) / total) * 100);
  const left = Math.max(0, Math.min(100 - width, ((day.min - overallMin) / total) * 100));
  return { left: `${left}%`, width: `${width}%`, background: barInk(((day.min + day.max) / 2 - overallMin) / total) };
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
  const advice = [text.clothing[adviceLevel(day)], ...notes.map((note) => text.clothingNotes[note])].join("，");
  const summary = text.daySummary(label.relative ? (label.relative === "today" ? text.today : text.tomorrow) : label.weekday, label.monthDay, condition, degrees(day.min), degrees(day.max), advice);
  const total = Math.max(1, overallMax - overallMin);
  const dotAt = now === null ? null : Math.max(2, Math.min(98, ((now - overallMin) / total) * 100));
  return (
    <li className="forecast-day" title={summary} aria-label={summary}>
      <span className="forecast-day__date">
        <span className="forecast-day__name">{label.relative === "today" ? text.today : label.relative === "tomorrow" ? text.tomorrow : label.weekday}</span>
        <span className="forecast-day__month-day">{label.monthDay}</span>
      </span>
      <WeatherIcon code={day.code} size={20} />
      <span className="forecast-day__condition">
        <span className="forecast-day__condition-text">{condition}</span>
        {notes.map((note) => <span key={note} className="forecast-day__note">{text.noteChips[note]}</span>)}
      </span>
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

/** The island's weather page: now, what to wear, and the next two weeks a line at a time. */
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
  const advice = [text.clothing[level], ...notes.map((note) => text.clothingNotes[note])].join("，");
  const uv = today ? today.uvMax : 0;
  // One scale for every row, so the bars can be compared down the list instead of each one filling its own width.
  const overallMin = shown.length ? Math.min(...shown.map((day) => day.min)) : 0;
  const overallMax = shown.length ? Math.max(...shown.map((day) => day.max)) : 0;

  return (
    <div className="forecast-panel" role="region" aria-label={text.title}>
      <section className="forecast-panel__now">
        <div className="forecast-panel__headline">
          <WeatherIcon code={current.code} size={34} />
          <span className="forecast-panel__temperature">{formatTemperature(current.temperature)}</span>
          <span className="forecast-panel__condition">{conditions[weatherCondition(current.code)]}</span>
        </div>
        <div className="forecast-panel__facts">
          <span>{text.feelsLike(degrees(current.feelsLike))}</span>
          <span>{text.humidity(Math.round(current.humidity))}</span>
          <span>{text.wind(Math.round(current.windSpeed))}</span>
          <span>{text.uv(today ? today.uvMax.toFixed(1) : "—", text.uvLevels[uvLevel(uv)])}</span>
        </div>
        <div className="forecast-panel__sky">
          <span className="forecast-panel__sky-item"><Sunrise size={13} strokeWidth={1.8} aria-hidden="true" />{text.sunrise(today?.sunrise ? clockTime(today.sunrise) : "—")}</span>
          <span className="forecast-panel__sky-item"><Sunset size={13} strokeWidth={1.8} aria-hidden="true" />{text.sunset(today?.sunset ? clockTime(today.sunset) : "—")}</span>
          <span className="forecast-panel__sky-item"><Droplets size={13} strokeWidth={1.8} aria-hidden="true" />{text.precipitation(today ? Math.round(today.precipitationProbability) : 0)}</span>
        </div>
        <p className="forecast-panel__advice"><Shirt className="forecast-panel__advice-icon" size={13} strokeWidth={1.8} aria-hidden="true" />{advice}</p>
      </section>
      {trend && (
        <p className="forecast-panel__trend" data-warmer={trend.warmer ? "" : undefined}>
          {trend.warmer ? text.trendWarmer(trend.delta) : text.trendColder(trend.delta)}
        </p>
      )}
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
