import { isPluginBarPage, NATIVE_BAR_PLUGINS } from "./barRegistry.ts";
import { visibleBarPages, type BarPageState } from "./barPages.ts";
import { PAGE_DOTS } from "./settingsLimits.ts";
import type { IslandSettings, LegacyIslandSettings, PageDot } from "./types";

export const BAR_ICON_LIMIT = { min: 3, max: 10 } as const;
const REGULAR_DOTS = [...PAGE_DOTS.filter((page) => !NATIVE_BAR_PLUGINS.some((id) => id === page)), "qq"] as const;
export type PageBarOrders = Pick<IslandSettings, "pageOrder" | "pageDrawer">;
export type PageBarZone = "bar" | "drawer";
export type PageBarLayout = PageBarOrders & { bar: PageDot[]; drawer: PageDot[]; hasDrawer: boolean };
export type PageBarControls = Pick<PageBarLayout, "bar" | "drawer" | "hasDrawer"> & {
  onReorder: (order: PageDot[]) => void;
  onMove: (page: PageDot, zone: PageBarZone, before: PageDot | null) => void;
};

function isPageDot(value: unknown): value is PageDot {
  if (typeof value !== "string") return false;
  if (value === "qq" || value === "plugin:externalStorage" || value === "plugin:quickLinks" || PAGE_DOTS.some((page) => page === value)) return true;
  // Plugin ids use the manifest's namespaced, lowercase id grammar.
  if (!isPluginBarPage(value)) return false;
  const id = value.slice("plugin:".length);
  return id.length <= 100 && /^[a-z][a-z0-9.-]*$/.test(id) && !/[.-]$/.test(id) && !id.includes("..");
}

function pageDots(value: unknown): PageDot[] {
  return Array.isArray(value) ? [...new Set(value.filter(isPageDot))] : [];
}

export function normalizePageBarSettings(settings: LegacyIslandSettings | null | undefined) {
  const drawer = pageDots(settings?.pageDrawer);
  const order = pageDots(settings?.pageOrder).filter((page) => !drawer.includes(page));
  // The absence of qq in BOTH arrays identifies the old layout: its message button followed
  // the plugin pages. Wait for the installed-panel registry before completing that migration.
  const modern = order.includes("qq") || drawer.includes("qq");
  const required = modern ? REGULAR_DOTS : PAGE_DOTS;
  order.push(...required.filter((page) => !order.includes(page) && !drawer.includes(page)));
  const max = settings?.barMaxIcons;
  const barMaxIcons = typeof max === "number" && Number.isFinite(max)
    ? Math.max(BAR_ICON_LIMIT.min, Math.min(BAR_ICON_LIMIT.max, Math.round(max))) : null;
  return { pageOrder: order, pageDrawer: drawer, barMaxIcons };
}

/** Only enabled, permanent buttons compete for a place in the bar. */
export function isConditionalBarPage(page: PageDot, settings: IslandSettings): boolean {
  return page === "translation" && !settings.translationShowInBar
    || page === "shelf" && settings.fileShelfBarMode === "whenFiles"
    || page === "battery" && settings.batteryHideWhenFullInBar
    || page === "forecast" && !settings.weatherShowInBar
    || page === "worldClock" && !settings.worldClockShowInBar;
}

/** Native and packaged panels are retained while disabled, removed only on uninstall. */
function reconcile(settings: IslandSettings, state: BarPageState): PageBarOrders {
  const { native, plugins } = state.registry ?? {};
  const installed = [
    ...(native ?? []),
    ...(plugins ?? []).map((plugin) => plugin.page),
  ];
  const modern = settings.pageOrder.includes("qq") || settings.pageDrawer.includes("qq");
  const retained = (page: PageDot) => {
    if (isPluginBarPage(page)) return plugins == null || installed.includes(page);
    if (NATIVE_BAR_PLUGINS.some((id) => id === page)) return native == null || installed.some((id) => id === page);
    return true;
  };
  const pageOrder = settings.pageOrder.filter(retained);
  const pageDrawer = settings.pageDrawer.filter(retained);
  for (const page of installed) {
    if (!pageOrder.includes(page) && !pageDrawer.includes(page)) pageOrder.push(page);
  }
  if (!modern) pageOrder.push("qq");
  return { pageOrder, pageDrawer };
}

export function limitPageBar(settings: IslandSettings, state: BarPageState, orders: PageBarOrders): PageBarOrders {
  if (settings.barMaxIcons === null) return orders;
  const overflow = orders.pageOrder
    .filter((page) => state.available[page] && !isConditionalBarPage(page, settings))
    .slice(settings.barMaxIcons);
  if (!overflow.length) return orders;
  return { pageOrder: orders.pageOrder.filter((page) => !overflow.includes(page)), pageDrawer: [...overflow, ...orders.pageDrawer] };
}

/** Reconcile installation, apply the cap, then show only the pages that have an entry right now. */
export function pageBarLayout(settings: IslandSettings, state: BarPageState): PageBarLayout {
  const orders = limitPageBar(settings, state, reconcile(settings, state));
  return {
    ...orders,
    bar: visibleBarPages(settings, state, orders.pageOrder),
    drawer: visibleBarPages(settings, state, orders.pageDrawer),
    hasDrawer: settings.barMaxIcons !== null || orders.pageDrawer.length > 0,
  };
}

export function samePageBar(a: PageBarOrders, b: PageBarOrders): boolean {
  return a.pageOrder.join() === b.pageOrder.join() && a.pageDrawer.join() === b.pageDrawer.join();
}

/** A drag in a zone reorders the shown items without displacing currently hidden entries. */
export function reorderPageBar(orders: PageBarOrders, visibleOrder: readonly PageDot[]): PageBarOrders {
  const reorder = (pages: PageDot[]) => {
    const next = visibleOrder.filter((page) => pages.includes(page));
    return pages.map((page) => visibleOrder.includes(page) ? next.shift() ?? page : page);
  };
  return { pageOrder: reorder(orders.pageOrder), pageDrawer: reorder(orders.pageDrawer) };
}

/** Cross-zone moves insert before the indicated page (or append), then enforce the limit. */
export function movePageBar(settings: IslandSettings, state: BarPageState, orders: PageBarOrders, page: PageDot, zone: PageBarZone, before: PageDot | null): PageBarOrders {
  if (!orders.pageOrder.includes(page) && !orders.pageDrawer.includes(page)) return orders;
  const pageOrder = orders.pageOrder.filter((id) => id !== page);
  const pageDrawer = orders.pageDrawer.filter((id) => id !== page);
  const to = zone === "bar" ? pageOrder : pageDrawer;
  const index = before ? to.indexOf(before) : -1;
  to.splice(index < 0 ? to.length : index, 0, page);
  return limitPageBar(settings, state, { pageOrder, pageDrawer });
}
