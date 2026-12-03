import { Disc3, LayoutPanelTop } from "lucide-react";
import { useTranslation } from "../../i18n";

export function MusicPageStyleButton({ vinyl, onToggle }: { vinyl: boolean; onToggle: () => void }) {
  const { music } = useTranslation();
  const label = vinyl ? music.switchToClassic : music.switchToVinyl;
  const Icon = vinyl ? LayoutPanelTop : Disc3;
  return (
    <button className="music-control-button music-page-style-button" type="button" aria-label={label} title={label} onClick={onToggle}>
      <Icon size={20} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
