import { useTranslation } from "../../i18n";
import { useCountdown } from "../../lib/useCountdown";
import { offWorkDeadline } from "./schedule.ts";
import { useWorkCountdown } from "./useWorkCountdown.ts";

/** A short readout for the collapsed island; only mounted while the plugin is switched on. */
export function CollapsedCountdown({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const t = useTranslation();
  const { settings, now } = useWorkCountdown();
  const seconds = useCountdown(active ? offWorkDeadline(now, settings) : null);
  const part = (value: number) => String(value).padStart(2, "0");
  const clock = `${part(Math.floor(seconds / 3600))}:${part(Math.floor(seconds / 60) % 60)}:${part(seconds % 60)}`;
  if (!settings.showCountdown) return null;
  return (
    <button className="off-work-countdown__collapsed" type="button"
      aria-label={t.offWorkCountdown.collapsed + " " + clock} title={t.offWorkCountdown.collapsed}
      onClick={onOpen}>
      {clock}
    </button>
  );
}
