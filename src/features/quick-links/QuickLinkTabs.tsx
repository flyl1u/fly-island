import { Plus } from "lucide-react";
import {
  useEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent, type MouseEvent,
} from "react";
import { useTranslation } from "../../i18n";
import {
  QUICK_LINK_TAB_COLORS, QUICK_LINK_TAB_NAME_MAX, QUICK_LINK_TABS_MAX, quickLinkTabDisplayName,
} from "./quickLinks.ts";
import type { QuickLinkTab } from "./types.ts";
import "./QuickLinkTabs.css";

/** Rough input width in em so a pill grows with a CJK or Latin name while it is renamed inline. */
function inputWidthEm(name: string): number {
  let width = 0;
  for (const char of name) width += char.codePointAt(0)! > 0x2e80 ? 1 : 0.62;
  return Math.max(2.4, Math.min(QUICK_LINK_TAB_NAME_MAX, width + 0.8));
}

/**
 * Pill tabs under the grid: one per site group, followed by a "+" to add one (up to six).
 * A leading spacer as wide as the "+" keeps the tabs themselves centred for any count.
 * Double-clicking a tab renames it inline when `onRename` is given; Enter or clicking away saves.
 */
export function QuickLinkTabs({
  tabs,
  activeTabId,
  onSelect,
  onAdd,
  onRename,
  dropTargetId = null,
}: {
  tabs: readonly QuickLinkTab[];
  activeTabId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRename?: (id: string, name: string) => void;
  /** Tab a dragged tile is hovering over; it grows slightly to show where releasing drops it. */
  dropTargetId?: string | null;
}) {
  const text = useTranslation().quickLinks.tabs;
  const full = tabs.length >= QUICK_LINK_TABS_MAX;
  const stop = (event: MouseEvent) => event.stopPropagation();
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editingId = editing?.id ?? null;

  useEffect(() => {
    if (!editingId) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editingId]);

  const finish = (commit: boolean) => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    setEditing(null);
    if (commit) onRename?.(current.id, current.draft);
  };

  return (
    <div className="quick-links-tabs" role="tablist" aria-label={text.label}>
      <span className="quick-links-tabs__spacer" aria-hidden="true" />
      {tabs.map((tab, index) => {
        const active = tab.id === activeTabId;
        const label = quickLinkTabDisplayName(tab, index, text);
        const fallback = quickLinkTabDisplayName({ name: "" }, index, text);
        const color = QUICK_LINK_TAB_COLORS[index % QUICK_LINK_TAB_COLORS.length];
        const style = { "--quick-links-tab-color": color } as CSSProperties;
        if (editing?.id === tab.id) {
          const shown = editing.draft || fallback;
          return (
            <span
              key={tab.id}
              role="tab"
              aria-selected={active}
              data-quick-link-tab-id={tab.id}
              className={`quick-links-tab quick-links-tab--editing${active ? " quick-links-tab--active" : ""}`}
              style={style}
            >
              <input
                ref={inputRef}
                className="quick-links-tab__input"
                aria-label={text.rename}
                value={editing.draft}
                maxLength={QUICK_LINK_TAB_NAME_MAX}
                placeholder={fallback}
                style={{ width: `${inputWidthEm(shown)}em` }}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={(event) => setEditing({ id: tab.id, draft: event.target.value })}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.stopPropagation();
                    finish(true);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    finish(false);
                  }
                }}
                onBlur={() => finish(true)}
              />
            </span>
          );
        }
        const dropping = dropTargetId === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={onRename ? text.renameHint : label}
            data-quick-link-tab-id={tab.id}
            className={`quick-links-tab${active ? " quick-links-tab--active" : ""}${dropping ? " quick-links-tab--drop-target" : ""}`}
            style={style}
            onClick={(event) => { stop(event); onSelect(tab.id); }}
            onDoubleClick={(event) => {
              if (!onRename) return;
              event.preventDefault();
              event.stopPropagation();
              setEditing({ id: tab.id, draft: tab.name });
            }}
          >
            <span className="quick-links-tab__name">{label}</span>
          </button>
        );
      })}
      <button
        type="button"
        className="quick-links-tabs__add"
        aria-label={text.add}
        title={full ? text.maxReached : text.add}
        disabled={full}
        onClick={(event) => { stop(event); if (!full) onAdd(); }}
      >
        <Plus size={12} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );
}
