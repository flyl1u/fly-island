import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { crossedReorderMidpoint } from "../../utils/order.ts";
import { QuickLinkEditor } from "./QuickLinkEditor.tsx";
import { QuickLinkIcon } from "./QuickLinkIcon.tsx";
import type { QuickLink } from "./types.ts";
import { moveQuickLink, removeQuickLink } from "./useQuickLinks.ts";
import "./QuickLinkRow.css";

/** One editable link: a handle for ordering, an edit toggle that expands the shared form, and a remove action. */
export function QuickLinkRow({ link, index }: { link: QuickLink; index: number }) {
  const text = useTranslation().quickLinks.settings;
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const press = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const cleanup = useRef<(() => void) | null>(null);

  // The ghost pill mounts only after the dragging state renders; place it under the pointer then.
  useLayoutEffect(() => {
    const current = press.current;
    const ghost = ghostRef.current;
    if (!dragging || !current || !ghost) return;
    ghost.style.transform = `translate3d(${current.x}px, ${current.y}px, 0)`;
  }, [dragging]);

  useEffect(() => () => {
    // Reordering can re-run an effect cleanup; an active drag keeps its window listeners until release.
    if (!press.current) cleanup.current?.();
  }, []);

  return (
    <div className={`quick-links-row${dragging ? " quick-links-row--dragging" : ""}`}
      data-quick-link-row={link.id} data-quick-link-index={index}>
      <SettingsRow title={
        <span className="quick-links-row__title">
          <button type="button" className="quick-links-row__grip" aria-label={text.moveNamed(link.name)}
            title={text.moveHint}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              const pointerId = event.pointerId;
              const id = link.id;
              const card = event.currentTarget.closest(".settings-group__card");
              const current = { pointerId, x: event.clientX, y: event.clientY };
              press.current = current;
              const finish = () => {
                cleanup.current?.();
                cleanup.current = null;
                press.current = null;
                setDragging(false);
              };
              const move = (moveEvent: PointerEvent) => {
                if (press.current?.pointerId !== moveEvent.pointerId) return;
                current.x = moveEvent.clientX;
                current.y = moveEvent.clientY;
                moveEvent.preventDefault();
                if (ghostRef.current) {
                  ghostRef.current.style.transform = `translate3d(${moveEvent.clientX}px, ${moveEvent.clientY}px, 0)`;
                }
                if (!card) return;
                const rows = [...card.querySelectorAll<HTMLElement>("[data-quick-link-row]")];
                const own = rows.find((row) => row.dataset.quickLinkRow === id);
                const ownIndex = Number(own?.dataset.quickLinkIndex ?? Number.NaN);
                if (!Number.isFinite(ownIndex)) return;
                // Any row can be the target, including one separated from the pointer by the row gap:
                // pick the nearest row vertically, then let the midpoint rule decide when to swap.
                let over: HTMLElement | undefined;
                let nearest = Number.POSITIVE_INFINITY;
                for (const row of rows) {
                  if (row === own) continue;
                  const rect = row.getBoundingClientRect();
                  const distance = moveEvent.clientY < rect.top
                    ? rect.top - moveEvent.clientY
                    : moveEvent.clientY > rect.bottom ? moveEvent.clientY - rect.bottom : 0;
                  if (distance < nearest) {
                    nearest = distance;
                    over = row;
                  }
                }
                if (!over) return;
                const rect = over.getBoundingClientRect();
                const targetIndex = Number(over.dataset.quickLinkIndex);
                if (!Number.isFinite(targetIndex) || targetIndex === ownIndex) return;
                if (!crossedReorderMidpoint(moveEvent.clientY, rect.top, rect.bottom, targetIndex < ownIndex)) return;
                moveQuickLink(id, targetIndex);
              };
              const end = (endEvent: PointerEvent) => {
                if (press.current?.pointerId !== endEvent.pointerId) return;
                finish();
              };
              const cancel = () => {
                if (press.current) finish();
              };
              cleanup.current?.();
              // Window listeners keep the drag alive when the row is reordered and its node moves.
              window.addEventListener("pointermove", move, { passive: false });
              window.addEventListener("pointerup", end);
              window.addEventListener("pointercancel", end);
              window.addEventListener("blur", cancel);
              cleanup.current = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", end);
                window.removeEventListener("pointercancel", end);
                window.removeEventListener("blur", cancel);
              };
              setDragging(true);
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              moveQuickLink(link.id, index + (event.key === "ArrowUp" ? -1 : 1));
            }}>
            <GripVertical size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
          {`${index + 1}. ${link.name}`}
        </span>
      } description={link.url}
        control={<div className="quick-links-row__actions">
          <SettingsLinkButton ariaLabel={text.editNamed(link.name)} onClick={() => setOpen((value) => !value)}>
            {open ? text.close : text.edit}
          </SettingsLinkButton>
          <SettingsLinkButton tone="danger" ariaLabel={text.removeNamed(link.name)}
            onClick={() => removeQuickLink(link.id)}>{text.remove}</SettingsLinkButton>
        </div>}>
        {open && <QuickLinkEditor link={link} onDone={() => setOpen(false)} />}
      </SettingsRow>
      {dragging && (
        <div ref={ghostRef} className="quick-links-row__ghost" aria-hidden="true">
          <QuickLinkIcon link={link} size={28} />
          <span className="quick-links-row__ghost-name">{link.name}</span>
        </div>
      )}
    </div>
  );
}
