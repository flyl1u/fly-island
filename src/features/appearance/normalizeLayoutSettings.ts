// Reading saved settings, part 1 (normalizeSettings in settings.ts): the island's look and size.
import { clamp } from "../../utils/number.ts";
import { getColorSetting } from "../../utils/color.ts";
import { DEFAULT_SETTINGS } from "./settingsDefaults.ts";
import { TODO_VISIBLE_ROWS, CLIPBOARD_VISIBLE_ROWS, COLLAPSED_CORNER_RADIUS, COLLAPSED_HEIGHT, COLLAPSED_PADDING, COLLAPSED_WIDTH, GLASS_BLUR, ISLAND_CORNER_RADIUS, ISLAND_FONT_PERCENT, MAX_COLLAPSED_SCALE, MIN_COLLAPSED_SCALE, TOP_EDGE_SHOULDER_SIZE, normalizeExpandedScale } from "./settingsLimits.ts";
import { CAPSULE_SHAPE_ENABLED } from "./islandShape.ts";
import { normalizeLocalFontFamily } from "./localFont.ts";
import type { IslandSettings, LegacyIslandSettings, Material } from "./types";

function normalizeSize(value: unknown, limits: { min: number; max: number; default: number; step?: number }) {
  if (typeof value !== "number" || !Number.isFinite(value)) return limits.default;
  const step = limits.step ?? 1;
  return clamp(Math.round(value / step) * step, limits.min, limits.max);
}

/** The automatic width's limits, 280 and 340 until chosen; the upper one never falls below the lower. */
function autoWidthLimits(min: unknown, max: unknown) {
  const lower = normalizeSize(min, { ...COLLAPSED_WIDTH, default: 280 });
  const upper = Math.max(lower, normalizeSize(max, COLLAPSED_WIDTH));
  return { collapsedAutoWidthMin: lower, collapsedAutoWidthMax: upper };
}

/** The saved material; older versions saved liquid glass as `appearanceMode: "liquidGlass"`. */
function normalizeMaterial(settings: LegacyIslandSettings | null | undefined): Material {
  const material = settings?.material;
  if (material === "classic" || material === "liquidGlass" || material === "frostedGlass") return material;
  return settings?.appearanceMode === "liquidGlass" ? "liquidGlass" : DEFAULT_SETTINGS.material;
}

/** The look that can still be set: style, font, opacity, the two sizes and the three colours. */
export function normalizeLayoutSettings(settings: LegacyIslandSettings | null | undefined) {
  const taskTextColor = getColorSetting(
    settings?.taskTextColor ?? settings?.pendingTodoColor,
    getColorSetting(settings?.taskTitleColor, DEFAULT_SETTINGS.taskTextColor),
  );
  const hasPreviousDefaultScales =
    settings?.collapsedScale === 0.81 && settings.expandedScale === 0.88;
  const collapsedScale = hasPreviousDefaultScales
    ? 0.82
    : settings?.collapsedScale ?? settings?.sizeScale ?? DEFAULT_SETTINGS.collapsedScale;
  const pageButtonStyle = settings?.pageButtonStyle;
  const font = settings?.fontFamily;
  return {
    topEdgeLayoutVersion: 1,
    fontFamily: font === "pixel" || font === "local" ? font : "system",
    localFontFamily: normalizeLocalFontFamily(settings?.localFontFamily),
    islandFontPercent: normalizeSize(settings?.islandFontPercent, ISLAND_FONT_PERCENT),
    pageButtonStyle: pageButtonStyle === "capsule" || pageButtonStyle === "icon" || pageButtonStyle === "iconLabel"
      ? pageButtonStyle
      : DEFAULT_SETTINGS.pageButtonStyle,
    material: normalizeMaterial(settings),
    colorScheme: settings?.colorScheme === "light" || settings?.colorScheme === "system" ? settings.colorScheme : DEFAULT_SETTINGS.colorScheme,
    glassIntensity: clamp(
      Number(settings?.glassIntensity ?? DEFAULT_SETTINGS.glassIntensity),
      25,
      100,
    ),
    glassBlur: normalizeSize(settings?.glassBlur, GLASS_BLUR),
    // Saved by older versions without a settings row; out-of-range values come back inside it.
    islandCornerRadius: normalizeSize(settings?.islandCornerRadius, ISLAND_CORNER_RADIUS),
    // Saved before 2026-11-18 it did not exist: the collapsed corners then followed the open ones
    // at 12 / 30, so derive it from the saved open radius and the island keeps its look.
    collapsedCornerRadius: normalizeSize(
      settings?.collapsedCornerRadius ?? (normalizeSize(settings?.islandCornerRadius, ISLAND_CORNER_RADIUS) * 12) / 30,
      COLLAPSED_CORNER_RADIUS,
    ),
    islandCornerShape: settings?.islandCornerShape === "round" ? "round" : DEFAULT_SETTINGS.islandCornerShape,
    islandShape: CAPSULE_SHAPE_ENABLED && settings?.islandShape === "capsule" ? "capsule" : DEFAULT_SETTINGS.islandShape,
    opacity: clamp(Number(settings?.opacity ?? DEFAULT_SETTINGS.opacity), 50, 100),
    collapsedScale: clamp(Number(collapsedScale), MIN_COLLAPSED_SCALE, MAX_COLLAPSED_SCALE),
    collapsedAutoWidth: settings?.collapsedAutoWidth !== false,
    ...autoWidthLimits(settings?.collapsedAutoWidthMin, settings?.collapsedAutoWidthMax),
    collapsedLyricsWidth: typeof settings?.collapsedLyricsWidth === "number" && Number.isFinite(settings.collapsedLyricsWidth)
      ? normalizeSize(settings.collapsedLyricsWidth, COLLAPSED_WIDTH) : null,
    collapsedWidth: normalizeSize(settings?.collapsedWidth, COLLAPSED_WIDTH),
    collapsedHeight: normalizeSize(settings?.collapsedHeight, COLLAPSED_HEIGHT),
    collapsedPadding: normalizeSize(settings?.collapsedPadding, COLLAPSED_PADDING),
    // On the slider's range; the three sizes of 3.0.0 keep their value.
    expandedScale: normalizeExpandedScale(settings?.expandedScale ?? DEFAULT_SETTINGS.expandedScale),
    taskTextColor,
    pageTextColor: getColorSetting(settings?.pageTextColor, ""),
    pulseColor: getColorSetting(
      settings?.pulseColor,
      DEFAULT_SETTINGS.pulseColor,
    ),
    islandBackgroundColor: getColorSetting(
      settings?.islandBackgroundColor,
      DEFAULT_SETTINGS.islandBackgroundColor,
    ),
    // Optional top-edge shoulders; invalid archives keep the default silhouette.
    topEdgeShoulders: typeof settings?.topEdgeShoulders === "boolean" ? settings.topEdgeShoulders : DEFAULT_SETTINGS.topEdgeShoulders,
    topEdgeShoulderSize: normalizeSize(settings?.topEdgeShoulderSize, TOP_EDGE_SHOULDER_SIZE),
    // Clipboard: retain the user's visible row count, including older saved values.
    clipboardVisibleRows: normalizeSize(settings?.clipboardVisibleRows, CLIPBOARD_VISIBLE_ROWS),
    clipboardHoverPreview: settings?.clipboardHoverPreview === true,
    todoVisibleRows: normalizeSize(settings?.todoVisibleRows, TODO_VISIBLE_ROWS),
    // Clipboard: only an explicit saved true opens the separate window.
    clipboardDetached: settings?.clipboardDetached === true,
    clipboardCloseOnBlur: settings?.clipboardCloseOnBlur === true,
  } satisfies Partial<IslandSettings>;
}
