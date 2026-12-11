import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { GripVertical } from "lucide-react";
import { NumberStepper } from "../../components/NumberStepper";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { usePointerReorder } from "../../components/reorder/usePointerReorder";
import { useLocale, useTranslation } from "../../i18n";
import { moveItem } from "../../utils/order";
import { BAR_ICON_LIMIT, isConditionalBarPage, movePageBar, pageBarLayout, reorderPageBar, type PageBarOrders, type PageBarZone } from "./barLayout";
import type { BarPageState } from "./barPages";
import { barPageVisual } from "./pageIcons";
import type { IslandSettings, PageDot } from "./types";
import "../../components/reorder/ReorderList.css";
import "./PageBarOrderRows.css";

const UNLIMITED = BAR_ICON_LIMIT.min - 1;

/** Appearance's two-zone list edits the same saved arrays as dragging on the actual island. */
export function PageBarOrderRows({ settings, state, onSettingsChange }: {
  settings: IslandSettings;
  state: BarPageState;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation();
  const { locale } = useLocale();
  const text = t.settings.appearance.pageBar;
  const layout = pageBarLayout(settings, state);
  const all = [...layout.pageOrder, ...layout.pageDrawer];
  const apply = (orders: PageBarOrders) => onSettingsChange({ ...settings, pageOrder: orders.pageOrder, pageDrawer: orders.pageDrawer });
  const move = (page: PageDot, zone: PageBarZone, before: PageDot | null) => apply(movePageBar(settings, state, layout, page, zone, before));
  const { containerRef, containerProps, itemProps, draggingId, dragOverZone } = usePointerReorder(all, (order) => apply(reorderPageBar(layout, order)), "y", "edge", {
    axes: { bar: "grid", drawer: "grid" },
    onDrop: (page, zone, before) => move(page, zone === "bar" ? "bar" : "drawer", before),
  });
  const refocus = useRef<PageDot | null>(null);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    containerRef.current?.querySelector<HTMLElement>(`[data-reorder-id="${CSS.escape(refocus.current)}"] .reorder-list__handle`)?.focus();
    refocus.current = null;
  });
  const moveWithKeys = (page: PageDot, zone: PageBarZone, event: KeyboardEvent) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    const across = zone === "bar" ? event.key === "ArrowRight" : event.key === "ArrowLeft";
    if (!step && !across) return;
    event.preventDefault();
    refocus.current = page;
    if (across) move(page, zone === "bar" ? "drawer" : "bar", null);
    else {
      const current = zone === "bar" ? layout.pageOrder : layout.pageDrawer;
      const next = moveItem(current, page, current.indexOf(page) + step);
      apply(zone === "bar" ? { ...layout, pageOrder: next } : { ...layout, pageDrawer: next });
    }
  };
  const section = (zone: PageBarZone, pages: PageDot[], title: string) => (
    <section className="page-bar-order__section" data-reorder-zone={zone} data-drag-over={dragOverZone === zone || undefined} aria-label={title}>
      <h4 className="page-bar-order__title">{title}</h4>
      <ol className="reorder-list">
        {pages.map((page, index) => {
          const { Icon, label } = barPageVisual(page, state.registry?.plugins ?? [], t, locale);
          const hint = !state.available[page] ? text.unavailable : isConditionalBarPage(page, settings) ? text.conditional : null;
          return <li key={page} className={`reorder-list__item${draggingId === page ? " reorder-list__item--dragging" : ""}`} {...itemProps(page)}>
            <span className="reorder-list__rank" aria-hidden="true">{index + 1}</span>
            <Icon className="reorder-list__icon" size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            <span className="reorder-list__text">
              <span className="reorder-list__name">{label}</span>
              {hint && <span className="reorder-list__hint">{hint}</span>}
            </span>
            <button type="button" className="reorder-list__handle" aria-label={text.moveLabel(label)} onKeyDown={(event) => moveWithKeys(page, zone, event)}>
              <GripVertical size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            </button>
          </li>;
        })}
      </ol>
      {!pages.length && <p className="page-bar-order__empty">{zone === "bar" ? text.emptyBar : text.emptyDrawer}</p>}
    </section>
  );
  return (
    <SettingsRow title={text.title} description={text.description} control={
      <NumberStepper ariaLabel={text.title}
        min={UNLIMITED} max={BAR_ICON_LIMIT.max} value={settings.barMaxIcons ?? UNLIMITED}
        formatValue={(value) => value === UNLIMITED ? text.unlimited : String(value)}
        onChange={(value) => {
          const next = { ...settings, barMaxIcons: value === UNLIMITED ? null : value };
          const orders = pageBarLayout(next, state);
          onSettingsChange({ ...next, pageOrder: orders.pageOrder, pageDrawer: orders.pageDrawer });
        }} />
    }>
      <div className="page-bar-order" ref={(node) => { containerRef.current = node; }} {...containerProps}>
        <div className="page-bar-order__sections">
          {section("bar", layout.pageOrder, text.bar)}
          {section("drawer", layout.pageDrawer, t.island.drawer)}
        </div>
      </div>
    </SettingsRow>
  );
}
