import { HEX_COLOR_PATTERN } from "../../utils/color.ts";
import { normalizeAgentSettings } from "./normalizeAgentSettings.ts";
import { normalizeBehaviorSettings } from "./normalizeBehaviorSettings.ts";
import { normalizeLayoutSettings } from "./normalizeLayoutSettings.ts";
import { DEFAULT_SETTINGS } from "./settingsDefaults.ts";
import type { IslandSettings, LegacyIslandSettings, Material } from "./types";

// Island settings (fly-island-settings): limits in settingsLimits.ts, first-launch values in
// settingsDefaults.ts, and reading saved ones in normalize*Settings.ts by area. New settings go in
// those files; this one keeps the entry points other code imports.
export * from "./settingsLimits.ts";

/** Whether a material is one of the glasses (the glass strength applies, the native side is told). */
export function isGlass(material: Material) {
  return material !== "classic";
}

/**
 * How opaque a glass's fallback tint is when no live blurred backdrop covers the pane (e.g.
 * capture paused/failed or a freshly grown region before the next frame arrives). At 100% opacity
 * it stays nearly opaque so sharp desktop content cannot bleed through, even at full glass
 * strength; lowering opacity scales it proportionally.
 */
export function glassTintAlpha(material: Material, glassIntensity: number, opacity = 100) {
  const strength = Math.min(100, Math.max(0, glassIntensity)) / 100;
  const scale = Math.min(100, Math.max(0, opacity)) / 100;
  const base = material === "liquidGlass" ? 0.98 - strength * 0.02 : 0.99 - strength * 0.01;
  return base * scale;
}
/**
 * The tint over the live blurred backdrop (island/glass_capture.rs). Lighter than glassTintAlpha,
 * because the canvas underneath is already blurred and opaque: what is behind shows only as soft
 * colour. Lowering opacity scales this tint proportionally; frosted stays milkier than liquid.
 */
export function glassBackdropTintAlpha(material: Material, glassIntensity: number, opacity = 100) {
  const strength = Math.min(100, Math.max(0, glassIntensity)) / 100;
  const scale = Math.min(100, Math.max(0, opacity)) / 100;
  const base = material === "liquidGlass" ? 0.6 - strength * 0.55 : 0.85 - strength * 0.5;
  return base * scale;
}
/**
 * The blur the live backdrop is drawn with. Liquid glass is a clear pane, so it takes three quarters
 * of the setting: the default 60% blurred a blue desktop into the frosted look (2026-11-30, owner).
 * Frosted glass keeps the full setting.
 */
export function glassCaptureBlur(material: Material, glassBlur: number) {
  return material === "liquidGlass" ? Math.round(glassBlur * 0.75) : glassBlur;
}
export { DEFAULT_SETTINGS } from "./settingsDefaults.ts";

/**
 * Settings that belong to the appearance page. Resetting the appearance or applying a
 * preset changes only these, so todo and tuck behavior chosen on the general page survive.
 * The tucked look joined them when it moved to the appearance page (2026-11-19).
 * The top margin (general page) and the idle todo count (todos page) are not among them,
 * so presets saved with those values no longer move the island or change the count.
 */
export const APPEARANCE_SETTING_KEYS = [
  "material",
  "colorScheme",
  "fontFamily",
  "localFontFamily",
  "islandFontPercent",
  "pageButtonStyle",
  "glassIntensity",
  "glassBlur",
  "opacity",
  "collapsedScale",
  "collapsedAutoWidth",
  "collapsedWidth",
  "collapsedHeight",
  "collapsedPadding",
  "expandedScale",
  "islandShape",
  "islandCornerRadius",
  "collapsedCornerRadius",
  "islandCornerShape",
  "topEdgeShoulders",
  "topEdgeShoulderSize",
  "tuckStyle",
  "tuckEdgeHeight",
  "maxPanelHeight",
  "taskTextColor",
  "pageTextColor",
  "pulseColor",
  "pulseBrightness",
  "islandBackgroundColor",
  "todoBackgroundColor",
  "showTitle",
  "showCollapsedText",
] as const satisfies readonly (keyof IslandSettings)[];

type AppearanceSettings = Pick<IslandSettings, (typeof APPEARANCE_SETTING_KEYS)[number]>;

/** `settings` with its appearance fields taken from `source`. */
export function withAppearanceFrom(settings: IslandSettings, source: IslandSettings): IslandSettings {
  const appearance = Object.fromEntries(
    APPEARANCE_SETTING_KEYS.map((key) => [key, source[key]]),
  ) as AppearanceSettings;

  return { ...settings, ...appearance };
}

export function hexToRgba(hex: string, alpha: number) {
  const normalized = HEX_COLOR_PATTERN.test(hex)
    ? hex.slice(1)
    : DEFAULT_SETTINGS.pulseColor.slice(1);
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/**
 * Saved settings read back. Only what Settings can still change is read; everything else (the
 * options removed to keep Settings short) always loads as its default, whatever an older
 * version saved, so nobody is left with a value they can no longer change back.
 */
export function normalizeSettings(
  settings: LegacyIslandSettings | null | undefined,
): IslandSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...normalizeLayoutSettings(settings),
    ...normalizeAgentSettings(settings),
    ...normalizeBehaviorSettings(settings),
  };
}

export function isSameSettings(a: IslandSettings, b: IslandSettings) {
  return (Object.keys(a) as (keyof IslandSettings)[]).every((key) => {
    const [left, right] = [a[key], b[key]];
    // The orders (collapsedPriority, collapsedLayout, collapsedHidden, pageOrder) are arrays, read back as new ones each time.
    return left === right || (Array.isArray(left) && Array.isArray(right) && left.join() === right.join());
  });
}
