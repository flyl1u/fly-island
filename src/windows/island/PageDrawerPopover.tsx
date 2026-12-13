import { useLayoutEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import "../../components/controls/SelectControl.css";
import "./PageDrawerPopover.css";

const CELL = 40;
const GAP = 8;
const PADDING = 12;
const COLUMNS = 4;
const WIDTH = COLUMNS * CELL + (COLUMNS - 1) * GAP + 2 * PADDING + 2;

/** The popup never grows the native window: align to its trigger and scroll within the panel. */
export function PageDrawerPopover({ open, triggerRef, popupRef, count, barKey, label, emptyLabel, children }: {
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  popupRef: RefObject<HTMLDivElement | null>;
  count: number;
  barKey: string;
  label: string;
  emptyLabel: string;
  children: ReactNode;
}) {
  const [position, setPosition] = useState({ left: 0, maxHeight: 0, width: WIDTH, scroll: false });
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const header = trigger?.closest<HTMLElement>(".island__header");
    const panel = header?.closest<HTMLElement>(".island__expanded");
    if (!trigger || !header || !panel) return;
    const measure = () => {
      const box = header.getBoundingClientRect();
      const button = trigger.getBoundingClientRect();
      const scale = box.width / header.offsetWidth || 1;
      const maxHeight = Math.max(0, (panel.getBoundingClientRect().bottom - box.bottom) / scale - 24);
      const rows = Math.max(1, Math.ceil(count / COLUMNS));
      const scroll = rows * CELL + (rows - 1) * GAP + 2 * PADDING + 2 > maxHeight;
      const width = WIDTH + (scroll ? GAP : 0);
      const start = (button.left - box.left) / scale;
      const aligned = start + width <= header.offsetWidth ? start : (button.right - box.left) / scale - width;
      const left = Math.max(0, Math.min(header.offsetWidth - width, aligned));
      setPosition((old) => old.left === left && old.maxHeight === maxHeight && old.width === width && old.scroll === scroll
        ? old : { left, maxHeight, width, scroll });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header); observer.observe(panel); observer.observe(trigger);
    return () => observer.disconnect();
  }, [count, barKey, triggerRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-reorder-id]")];
    const at = items.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const delta = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS } as Record<string, number | undefined>)[event.key];
    if (delta === undefined) return;
    event.preventDefault(); event.stopPropagation();
    items[Math.max(0, Math.min(items.length - 1, at + delta))]?.focus();
  };
  return (
    <div id="island-page-drawer" ref={popupRef} role="dialog" aria-label={label}
      className="select-control__menu island-page-drawer" data-open={open ? "true" : "false"}
      data-reorder-zone="drawer" data-window-drag="false" aria-hidden={!open || undefined} inert={!open || undefined}
      style={{ left: position.left, right: "auto", maxHeight: position.maxHeight, width: position.width, overflowY: position.scroll ? "auto" : "visible" }}
      onKeyDown={onKeyDown}>
      {count ? children : <span className="island-page-drawer__empty">{emptyLabel}</span>}
    </div>
  );
}
