import type { PageDot } from "../../features/appearance/types";
import { isPageEnabled, type IslandFeatures } from "./features.ts";
import type { IslandPage } from "./types";

/**
 * The pages the wheel steps through: the Agent page, the visible bar pages, then the drawer
 * (translation only while it opens inside the island, a detached clipboard not at all, since
 * both open a window of their own).
 */
export function wheelPageOrder(visiblePages: PageDot[], features: IslandFeatures, clipboardDetached: boolean): IslandPage[] {
  const pages: IslandPage[] = [];
  if (features.agents) pages.push("agents");
  for (const dot of visiblePages) {
    if (dot === "clipboard" && clipboardDetached) continue;
    if (isPageEnabled(dot, features)) pages.push(dot);
  }
  return pages;
}

/** The page `direction` (1 down, -1 up) steps from `page` to, round the ends; null with nowhere to go. */
export function nextWheelPage(pages: IslandPage[], page: IslandPage, direction: 1 | -1): IslandPage | null {
  if (pages.length === 0) return null;
  const index = pages.indexOf(page);
  if (index < 0) return pages[direction > 0 ? 0 : pages.length - 1];
  const next = pages[(index + direction + pages.length) % pages.length];
  return next === page ? null : next;
}
