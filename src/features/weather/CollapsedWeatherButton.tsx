import type { PointerEventHandler } from "react";
import { useTranslation } from "../../i18n";
import { CollapsedWeather } from "./CollapsedWeather";
import { formatTemperature, weatherCondition, type WeatherLocation, type WeatherReading } from "./model";

type DragHandlers = {
  onPointerDown: PointerEventHandler<HTMLButtonElement>;
  onPointerMove: PointerEventHandler<HTMLButtonElement>;
  onPointerUp: PointerEventHandler<HTMLButtonElement>;
  onPointerCancel: PointerEventHandler<HTMLButtonElement>;
};

/** The collapsed island's weather, now a target that opens the outlook page. */
export function CollapsedWeatherButton({ location, reading, drag, wasDragged, onOpen }: {
  location: WeatherLocation;
  reading: WeatherReading;
  drag: DragHandlers;
  /** True when the press turned into a window drag, which must not also open the page. */
  wasDragged: () => boolean;
  onOpen: () => void;
}) {
  const t = useTranslation();
  const conditions = t.settings.plugins.clockWeather.conditions;
  const label = t.settings.plugins.clockWeather.weatherLabel(location.name, conditions[weatherCondition(reading.code)], formatTemperature(reading.temperature));
  return (
    <button
      className="island__weather-button"
      type="button"
      aria-label={label}
      data-tip={t.forecast.title}
      {...drag}
      onClick={(event) => {
        event.stopPropagation();
        if (event.detail !== 0 && wasDragged()) return;
        onOpen();
      }}
    >
      <CollapsedWeather location={location} reading={reading} />
    </button>
  );
}
