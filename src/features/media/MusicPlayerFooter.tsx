import { Pause, Play, RefreshCcw, Settings2, SkipBack, SkipForward } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { MediaState } from "./api";
import { MusicPlayModeMenu } from "./MusicPlayModeMenu";
import { isPlayModeAvailable, PLAY_MODES, playModeOf, type PlayMode } from "./playMode";
import { MusicProgress } from "./MusicProgress";
import { MusicVolumeControl } from "./MusicVolumeControl";

type MusicPlayerFooterProps = {
  active?: boolean;
  mediaState: MediaState;
  /** The track's length; a player that reports none borrows the lyrics source's. */
  durationMs: number;
  isTrackChanging: boolean;
  /** Shows the volume slider for a moment, after the wheel moved the volume. */
  volumeRevealed: boolean;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek?: (positionMs: number) => void;
  onSetVolume?: (level: number) => void;
  onSetPlayMode?: (mode: PlayMode) => void;
  vinyl: boolean;
  onTogglePageStyle?: () => void;
  onOpenSettings?: () => void;
};

/**
 * Both styles share the transport, with play centered between the side controls.
 */
export function MusicPlayerFooter({
  active = true,
  mediaState,
  durationMs,
  isTrackChanging,
  volumeRevealed,
  onPlayPause,
  onNext,
  onPrevious,
  onSeek,
  onSetVolume,
  onSetPlayMode,
  vinyl,
  onTogglePageStyle,
  onOpenSettings,
}: MusicPlayerFooterProps) {
  const t = useTranslation();
  const isPlaying = mediaState.playbackStatus === "playing";
  const prevDisabled = mediaState.available && !mediaState.canPrevious;
  const nextDisabled = mediaState.available && !mediaState.canNext;
  const mode = playModeOf(mediaState);
  const canChangeMode = Boolean(mediaState.activeSessionId && onSetPlayMode
    && PLAY_MODES.some((item) => item !== mode && isPlayModeAvailable(mediaState, item)));
  return (
    <>
      <MusicProgress mediaState={mediaState} durationMs={durationMs} onSeek={onSeek} active={active} />
      <div className="music-player__controls">
        <div className="music-transport">
          <div className="music-transport__start">
            {canChangeMode || onTogglePageStyle ? (
              <MusicPlayModeMenu
                mediaState={mediaState}
                onSetMode={onSetPlayMode}
                showModes={canChangeMode}
                vinyl={vinyl}
                onTogglePageStyle={onTogglePageStyle}
                onOpenSettings={onOpenSettings}
              />
            ) : onOpenSettings && (
              <button className="music-control-button music-control-button--side" type="button" aria-label={t.music.musicSettings} onClick={onOpenSettings}>
                <Settings2 size={20} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
          <button className="music-control-button" type="button" aria-label={t.music.previousTrack} disabled={prevDisabled} onClick={onPrevious}>
            <SkipBack size={22} strokeWidth={1.5} fill="currentColor" />
          </button>
          <button
            className="music-control-button music-control-button--primary"
            type="button"
            aria-label={isPlaying ? t.music.pause : t.music.play}
            aria-busy={isTrackChanging}
            onClick={onPlayPause}
          >
            {isTrackChanging ? (
              <RefreshCcw className="music-control-button__track-change" size={22} strokeWidth={2} />
            ) : isPlaying ? (
              <Pause size={26} strokeWidth={1.5} fill="currentColor" />
            ) : (
              <Play size={26} strokeWidth={1.5} fill="currentColor" className="music-control-button__play-icon" />
            )}
          </button>
          <button className="music-control-button" type="button" aria-label={t.music.nextTrack} disabled={nextDisabled} onClick={onNext}>
            <SkipForward size={22} strokeWidth={1.5} fill="currentColor" />
          </button>
          <div className="music-transport__end">
            <MusicVolumeControl mediaState={mediaState} onSetVolume={onSetVolume} revealed={volumeRevealed} />
          </div>
        </div>
      </div>
    </>
  );
}
