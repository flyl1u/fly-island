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

/** One listed day: its name, the weather, the chance of rain and the two temperatures. */
function ForecastDayRow({ day, index, localeTag }: { day: ForecastDay; index: number; localeTag: string }) {
  const t = useTranslation();
  const text = t.forecast;
  const conditions = t.settings.plugins.clockWeather.conditions;
  const label = dayLabel(day.date, index, localeTag);
  const condition = conditions[weatherCondition(day.code)];
  const notes = adviceNotes(day);
  const advice = [text.clothing[adviceLevel(day)], ...notes.map((note) => text.clothingNotes[note])].join("，");
  const summary = text.daySummary(label.relative ? (label.relative === "today" ? text.today : text.tomorrow) : label.weekday, label.monthDay, condition, degrees(day.min), degrees(day.max), advice);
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
      <span className="forecast-day__temps">
        <span className="forecast-day__max">{degrees(day.max)}°</span>
        <span className="forecast-day__min">{degrees(day.min)}°</span>
      </span>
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
  const today = daily[0];
  const trend = colderOrWarmer(daily);
  const level = today ? adviceLevel(today) : "mild";
  const notes = today ? adviceNotes(today) : [];
  const advice = [text.clothing[level], ...notes.map((note) => text.clothingNotes[note])].join("，");
  const uv = today ? today.uvMax : 0;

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
          {daily.slice(0, FORECAST_DAYS).map((day, index) => (
            <ForecastDayRow key={day.date} day={day} index={index} localeTag={t.localeTag} />
          ))}
        </ul>
      </div>
    </div>
  );
}
