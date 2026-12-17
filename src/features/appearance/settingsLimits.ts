// The ranges and choices island settings are kept within, and the fallbacks they rest on.
import type { AgentQuotaSource, AgentSessionGroup, AgentSessionSort, CollapsedItem, CollapsedSlot, BuiltinPageDot } from "./types";

export const AGENT_SESSION_SORTS: readonly AgentSessionSort[] = ["status", "recent", "firstSeen"];
export const AGENT_SESSION_GROUPS: readonly AgentSessionGroup[] = ["computer", "project", "none"];
export const AGENT_QUOTA_SOURCES: readonly AgentQuotaSource[] = ["claudeCode", "codex", "dsh", "workbuddy", "kimiCode", "zcode", "antigravity", "relay"];
/** Choices for how far back the Agent page lists sessions, in hours. */
export const AGENT_SESSION_HOURS = [1, 2, 6, 24] as const;
/** How long a page opened for an agent alert stays, in seconds. */
export const AGENT_ALERT_SECONDS = [3, 5, 8, 15, 30] as const;

// Bottom corner radius of the expanded island; every other island radius scales from it
// (IslandShell.css). 1.4x a 30px corner, for Apple's continuous corner (cornerShape.ts); the
// collapsed bar's corners come out at 31px of its 38px height.
export const DEFAULT_ISLAND_CORNER_RADIUS = 42;
export const DEFAULT_HOVER_EXPAND_DELAY_MS = 0;
export const DEFAULT_HOVER_COLLAPSE_DELAY_MS = 0;
export const DEFAULT_AUTO_TUCK_RETRACT_DELAY_MS = 500;
// Tallest panel before the todo list and other long pages scroll. The default is the
// height the todo page reached before this was a setting (six rows).
export const DEFAULT_MAX_PANEL_HEIGHT = 490;
// Rows the clipboard page shows before it scrolls: a short page, the rest a scroll away.
export const DEFAULT_CLIPBOARD_VISIBLE_ROWS = 4;
export const DEFAULT_AGENT_VISIBLE_ROWS = 2;
export const MIN_AGENT_VISIBLE_ROWS = 2;
// Leave room for the larger island font and the quota row within the native window.
export const MAX_AGENT_VISIBLE_ROWS = 5;
// File shelf cap; matches MAX_ITEMS in src-tauri/src/file_shelf/store.rs.
export const DEFAULT_SHELF_ITEMS = 100;
export const DEFAULT_AUTO_COPY_OTP = true;
/**
 * Seconds the open island waits after the cursor leaves before it collapses (0 never), and the
 * seconds the collapsed island idles before it tucks into a line at the top edge. Both typed in.
 */
export const AUTO_COLLAPSE_SECONDS = { min: 0, max: 600, default: 30 } as const;
export const TUCK_DELAY_SECONDS = { min: 3, max: 600, default: 30 } as const;
/** How long the pointer must stay on the tucked island while a browser is foregrounded. */
export const BROWSER_AUTO_TUCK_DELAY_SECONDS = { min: 0, max: 10, step: 0.01, default: 0.65 } as const;
export const TODO_ROTATION_SECONDS = { min: 1, max: 60, default: 5 } as const;
export const TODO_SCROLL_SPEED = { min: 10, max: 40, step: 5, default: 20 } as const;
export const MESSAGE_PREVIEW_SECONDS = { min: 3, max: 30, step: 1, default: 5 } as const;
/** Adaptive message previews (messageAutoExpand): the largest size, before scale, and how long one stays. */
export const MESSAGE_EXPAND_MAX_WIDTH = { min: 320, max: 720, step: 20, default: 520 } as const;
export const MESSAGE_EXPAND_MAX_HEIGHT = { min: 80, max: 360, step: 10, default: 180 } as const;
export const MESSAGE_EXPAND_SECONDS = { min: 3, max: 60, step: 1, default: 12 } as const;
/** How long a message preview stays while game mode is quiet (gameShowNotices). */
export const GAME_NOTICE_SECONDS = { min: 2, max: 30, step: 1, default: 4 } as const;
/** Cycle duration (seconds) for the tucked line's unseen-message breathing animation. */
export const UNSEEN_BREATHE_SECONDS = { min: 0.5, max: 6, step: 0.5, default: 3 } as const;
/** Auto-cleanup choices for the file shelf, in days; 0 never cleans up. */
export const SHELF_CLEANUP_DAYS = [0, 1, 7, 30] as const;
export const DEFAULT_TASK_TEXT_COLOR = "#FFFFFF";

export const ISLAND_FONT_PERCENT = { min: 90, max: 120, step: 5, default: 100 } as const;
// Rust clamps to the same range (MIN/MAX_COLLAPSED_ISLAND_WIDTH in island/geometry.rs). The stage
// window must hold max × the largest collapsed scale: STAGE_WINDOW_WIDTH there and the width in
// tauri.conf.json (B3-2, 2026-11-25: 240–480 widened to 160–720).
export const COLLAPSED_WIDTH = { min: 160, max: 720, default: 340 } as const;
// The floor was 32 until 2026-11-19 (用户要求最小值 26px); Rust clamps to the same range (geometry.rs).
export const COLLAPSED_HEIGHT = { min: 26, max: 60, default: 38 } as const;
/** The collapsed island's side space; 18 is what it always was. */
export const COLLAPSED_PADDING = { min: 4, max: 32, default: 18 } as const;
// Optional top-edge shoulder strength, before the island scale is applied.
export const TOP_EDGE_SHOULDER_SIZE = { min: 4, max: 20, default: 10 } as const;
// Bottom corner radius of the expanded island (Appearance → Notch & shape); Rust accepts 8–96
// (MIN_CORNER_RADIUS / MAX_CORNER_RADIUS in src-tauri/src/island/geometry.rs).
export const ISLAND_CORNER_RADIUS = { min: 8, max: 96, default: DEFAULT_ISLAND_CORNER_RADIUS } as const;
// The collapsed bar's corners (2026-11-18, set apart from the open island's). The default is what
// the old 12 / 30 ratio drew from the default open radius, so the island looks as it did.
export const COLLAPSED_CORNER_RADIUS = { min: 0, max: 40, default: (DEFAULT_ISLAND_CORNER_RADIUS * 12) / 30, step: 0.1 } as const;
// The glass's blur of what is behind it, 30 to 100: below 30 the backdrop was nearly sharp and the
// text hard to read (2026-11-18, owner). Older settings under 30 read back as 30.
export const GLASS_BLUR = { min: 30, max: 100, default: 60 } as const;
// Px of the island the "edge" tuck leaves on screen; Rust accepts 3–20 (geometry.rs). 10 was fixed before.
export const TUCK_EDGE_HEIGHT = { min: 3, max: 20, default: 10 } as const;
export const MIN_COLLAPSED_SCALE = 0.75;
export const MAX_COLLAPSED_SCALE = 1.4;

/**
 * The expanded island's size (Appearance → "Expanded size"): a slider over this range in steps
 * of 0.01, stored as the scale in `expandedScale`. Width and height grow together; the native
 * window (src-tauri/src/island/) accepts 0.75–1.4 and makes room for the scaled height, and the
 * 820px-wide window holds the widest island (560 x 1.2 = 672px).
 */
export const MIN_EXPANDED_SCALE = 0.85;
export const MAX_EXPANDED_SCALE = 1.2;

/**
 * A saved scale on the slider: the small / medium / large sizes of 3.0.0 (0.9 / 1 / 1.1) stay as
 * they are, anything older (0.75–1.4) comes within the range, and a non-number falls back to 1.
 */
export function normalizeExpandedScale(value: unknown) {
  const scale = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(scale)) return 1;
  return Math.round(Math.min(MAX_EXPANDED_SCALE, Math.max(MIN_EXPANDED_SCALE, scale)) * 100) / 100;
}

/** The collapsed island's items, in their default order: a running agent, then lyrics, then todos. */
export const COLLAPSED_ITEMS: readonly CollapsedItem[] = ["agent", "lyrics", "todo", "centeredClock"];
/** The collapsed island's layout as it always was: the light and the text, then the icons on its right. */
export const COLLAPSED_SLOTS: readonly CollapsedSlot[] = ["pulse", "todoIcon", "text", "centeredClock", "mail", "shelf", "music", "agents", "clock", "weather", "battery", "offWorkCountdown"];
/** The original draggable dots; plugins and the message button followed these in older profiles. */
export const PAGE_DOTS: readonly BuiltinPageDot[] = ["todo", "music", "clipboard", "shelf", "translation", "battery", "offWorkCountdown", "history", "forecast", "worldClock"];

/** `value` when it is one of `allowed`, else `fallback`: a saved choice from an older or newer build. */
export function oneOf<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

// Clipboard: rows visible in the island before the list scrolls.
// 8 is what the default panel height limit (490) already fitted, so nothing changes until it is set.
export const TODO_VISIBLE_ROWS = { min: 3, max: 12, default: 8 } as const;
export const CLIPBOARD_VISIBLE_ROWS = { min: 3, max: 8, default: DEFAULT_CLIPBOARD_VISIBLE_ROWS } as const;
