import { useEffect, useId, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { Check, Disc3, LayoutPanelTop, Repeat, Repeat1, Settings2, Shuffle } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { MediaState } from "./api";
import { isPlayModeAvailable, PLAY_MODES, playModeOf, type PlayMode } from "./playMode";
import "./MusicPlayModeMenu.css";

type IconProps = { size?: number; strokeWidth?: number };

/** In order: the list's lines with an arrow running down beside them (lucide has no such glyph). */
function InOrder({ size = 24, strokeWidth = 2 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h11M3 12h11M3 18h7M19 5v14M15.5 15.5 19 19l3.5-3.5" />
    </svg>
  );
}

const ICONS: Record<PlayMode, ComponentType<IconProps>> = {
  order: InOrder, list: Repeat, track: Repeat1, shuffle: Shuffle,
};

type MusicPlayModeMenuProps = {
  mediaState: Pick<MediaState, "shuffleActive" | "repeatMode" | "canShuffle" | "canRepeat">;
  onSetMode?: (mode: PlayMode) => void;
  /** False when the player takes no mode changes: the menu then holds only the style and settings. */
  showModes?: boolean;
  vinyl?: boolean;
  /** Switches the page between vinyl and classic (user, 2026-12-03: a button of its own looked out of place). */
  onTogglePageStyle?: () => void;
  onOpenSettings?: () => void;
};

/**
 * The transport's left button, mirroring the volume at its right: it shows how the list plays and
 * opens a small menu above it with the four modes (the current one ticked) and, under a line, the
 * music settings — which keeps the page's top right free of buttons.
 */
export function MusicPlayModeMenu({ mediaState, onSetMode, showModes = true, vinyl = false, onTogglePageStyle, onOpenSettings }: MusicPlayModeMenuProps) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const mode = playModeOf(mediaState);
  const Icon = showModes ? ICONS[mode] : Settings2;
  const StyleIcon = vinyl ? LayoutPanelTop : Disc3;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside, true);
    menuRef.current?.querySelector<HTMLButtonElement>("[aria-checked='true'], button:not(:disabled)")?.focus({ preventScroll: true });
    return () => window.removeEventListener("pointerdown", closeOutside, true);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus({ preventScroll: true });
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      close(event.key === "Escape");
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus({ preventScroll: true });
  };

  return (
    <div className="music-mode-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        className="music-control-button music-control-button--side"
        type="button"
        aria-label={showModes ? `${t.music.playModeLabel(t.music.playModes[mode])} · ${t.music.playModeMenu}` : t.music.musicSettings}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-play-mode={showModes ? mode : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon size={20} strokeWidth={2} />
      </button>
      {open && (
        <div ref={menuRef} id={menuId} className="music-mode-menu__popup" role="menu" aria-label={t.music.playModeMenu} onKeyDown={onMenuKey}>
          {showModes && PLAY_MODES.map((item) => {
            const ItemIcon = ICONS[item];
            return (
              <button
                key={item}
                className="music-mode-menu__item"
                type="button"
                role="menuitemradio"
                aria-checked={item === mode}
                disabled={!isPlayModeAvailable(mediaState, item) && item !== mode}
                data-play-mode={item}
                onClick={() => {
                  close(true);
                  onSetMode?.(item);
                }}
              >
                <ItemIcon size={16} strokeWidth={2} />
                <span>{t.music.playModes[item]}</span>
                {item === mode && <Check className="music-mode-menu__check" size={14} strokeWidth={2.25} />}
              </button>
            );
          })}
          {showModes && <div className="music-mode-menu__divider" role="separator" />}
          {onTogglePageStyle && (
            <button
              className="music-mode-menu__item music-page-style-item"
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                onTogglePageStyle();
              }}
            >
              <StyleIcon size={16} strokeWidth={2} />
              <span>{vinyl ? t.music.switchToClassic : t.music.switchToVinyl}</span>
            </button>
          )}
          <button
            className="music-mode-menu__item"
            type="button"
            role="menuitem"
            onClick={() => {
              close(false);
              onOpenSettings?.();
            }}
          >
            <Settings2 size={16} strokeWidth={2} />
            <span>{t.music.musicSettings}</span>
          </button>
        </div>
      )}
    </div>
  );
}
