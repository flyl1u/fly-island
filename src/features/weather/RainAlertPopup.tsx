import { Umbrella } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { Translations } from "../../i18n/types";
import type { RainAlert } from "./forecast";
import "./RainAlertPopup.css";

/** "In about 20 minutes: rain, take an umbrella", or that it is already coming down. */
export function rainAlertText(alert: RainAlert, text: Translations["forecast"], conditions: Translations["settings"]["plugins"]["clockWeather"]["conditions"]): string {
  const condition = conditions[alert.condition];
  return alert.minutes <= 1 ? text.rainNow(condition) : text.rainAlert(alert.minutes, condition);
}

/** The collapsed island's weather alert, laid out like the usage and battery lines beside it. */
export function RainAlertPopup({ alert }: { alert: RainAlert }) {
  const t = useTranslation();
  const message = rainAlertText(alert, t.forecast, t.settings.plugins.clockWeather.conditions);
  return (
    <span className="weather-rain-alert" role="status">
      <Umbrella className="weather-rain-alert__icon" size={16} strokeWidth={2} aria-hidden="true" />
      <span className="weather-rain-alert__text">{message}</span>
    </span>
  );
}
