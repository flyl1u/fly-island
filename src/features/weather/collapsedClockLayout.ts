import { COLLAPSED_WIDTH, FIRST_LAUNCH_SETTINGS } from "../appearance/index.ts";
import type { IslandSettings } from "../appearance/types";
import { clamp } from "../../utils/number.ts";
import { fitClockWeather, minimumSecondaryClockWidth } from "./model.ts";

// Budget for the short label, time, separators and a cross-day badge at the largest label width.
const SECONDARY_CLOCK_ALLOWANCE = 120;
// Leave room for other status slots when increasing an explicitly chosen width.
const RECOMMENDED_WIDTH_SLACK = 36;

type ClockWidthSettings = Pick<IslandSettings,
  "collapsedAutoWidth" | "collapsedAutoWidthMin" | "collapsedAutoWidthMax" | "collapsedWidth" | "islandFontPercent">;

/** The same width budget controls the visible slots, automatic sizing and the settings hint. */
export function collapsedClockLayout(settings: ClockWidthSettings, {
  clock, weather, secondaryClock, preferredWidth, widthPreview,
}: {
  clock: boolean; weather: boolean; secondaryClock: boolean; preferredWidth?: number; widthPreview?: number;
}) {
  const fontScale = settings.islandFontPercent / 100;
  const wantSecondary = clock && secondaryClock;
  const automatic = settings.collapsedAutoWidth && widthPreview === undefined;
  const savedMax = settings.collapsedAutoWidthMax;
  const allowance = automatic && wantSecondary ? Math.ceil(SECONDARY_CLOCK_ALLOWANCE * fontScale) : 0;
  // A custom upper bound still governs the whole island. The first-launch value leaves room
  // for the extra clock without changing the saved range or extending the ordinary text budget.
  const max = savedMax === FIRST_LAUNCH_SETTINGS.collapsedAutoWidthMax
    ? Math.min(COLLAPSED_WIDTH.max, savedMax + allowance) : savedMax;
  const range = automatic ? { min: settings.collapsedAutoWidthMin, max } : null;
  const fixedLyricsWidth = range && preferredWidth !== undefined ? clamp(preferredWidth, range.min, savedMax) : undefined;
  const minimum = wantSecondary ? minimumSecondaryClockWidth(weather, fontScale) : 0;
  const widenedLyricsWidth = fixedLyricsWidth === undefined ? undefined : Math.min(max, fixedLyricsWidth + allowance);
  const lyricsWidth = widenedLyricsWidth !== undefined && widenedLyricsWidth >= minimum ? widenedLyricsWidth : fixedLyricsWidth;
  const width = widthPreview ?? (range ? lyricsWidth ?? range.max : settings.collapsedWidth);
  const fit = fitClockWeather(width, clock, weather, fontScale, wantSecondary);
  const recommendedWidth = wantSecondary && !fit.secondaryClock
    ? Math.min(COLLAPSED_WIDTH.max, minimum + RECOMMENDED_WIDTH_SLACK) : null;
  return { fit, range, preferredWidth: lyricsWidth ?? preferredWidth, recommendedWidth };
}
