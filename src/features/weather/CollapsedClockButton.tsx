import type { PointerEventHandler } from "react";
import { useTranslation } from "../../i18n";
import { CollapsedClock } from "./CollapsedClock";
import { formatClock } from "./model";
import { useMinuteNow } from "./useMinuteNow";
import { getWorldClockReading, type WorldClockItem } from "./worldClock";

type DragHandlers = {
  onPointerDown: PointerEventHandler<HTMLButtonElement>;
  onPointerMove: PointerEventHandler<HTMLButtonElement>;
  onPointerUp: PointerEventHandler<HTMLButtonElement>;
  onPointerCancel: PointerEventHandler<HTMLButtonElement>;
};

/** The collapsed island's clock, optionally paired with a secondary time zone; opens the world clock page. */
export function CollapsedClockButton({
  active,
  secondary = null,
  drag,
  wasDragged,
  onOpen,
}: {
  active: boolean;
  secondary?: WorldClockItem | null;
  drag: DragHandlers;
  /** True when the press turned into a window drag, which must not also open the page. */
  wasDragged: () => boolean;
  onOpen: () => void;
}) {
  const now = useMinuteNow(active);
  const t = useTranslation().worldClock;
  const localTime = formatClock(now);
  const reading = secondary ? getWorldClockReading(secondary, now) : null;
  const ariaLabel = reading
    ? t.collapsedLabel(localTime, reading.label, reading.time)
    : t.openWorldClock(localTime);

  return (
    <button
      className="island__clock-button"
      type="button"
      aria-label={ariaLabel}
      data-tip={t.title}
      {...drag}
      onClick={(event) => {
        event.stopPropagation();
        if (event.detail !== 0 && wasDragged()) return;
        onOpen();
      }}
    >
      <CollapsedClock active={active} secondary={secondary} now={now} />
    </button>
  );
}
