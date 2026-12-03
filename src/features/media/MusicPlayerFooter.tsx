import { Pause, Play, RefreshCcw, SkipBack, SkipForward } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { MediaState } from "./api";
import { MusicPlayModeMenu } from "./MusicPlayModeMenu";
import type { PlayMode } from "./playMode";
import { MusicProgress } from "./MusicProgress";
import { MusicVolumeControl } from "./MusicVolumeControl";

type MusicPlayerFooterProps = {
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
  /** Opens Settings > Music, from the play-mode menu. */
  onOpenSettings?: () => void;
};

/**
 * The bottom of the music page, the same in both styles: the progress bar across the page, then
 * one symmetric row — the play-mode menu, previous, play, next, volume.
 */
export function MusicPlayerFooter({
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
  onOpenSettings,
}: MusicPlayerFooterProps) {
  const t = useTranslation();
  const isPlaying = mediaState.playbackStatus === "playing";
  const prevDisabled = mediaState.available && !mediaState.canPrevious;
  const nextDisabled = mediaState.available && !mediaState.canNext;
  return (
    <>
      <MusicProgress mediaState={mediaState} durationMs={durationMs} onSeek={onSeek} />
      <div className="music-player__controls">
        <div className="music-transport">
          <MusicPlayModeMenu mediaState={mediaState} onSetMode={onSetPlayMode} onOpenSettings={onOpenSettings} />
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
          <MusicVolumeControl mediaState={mediaState} onSetVolume={onSetVolume} revealed={volumeRevealed} />
        </div>
      </div>
    </>
  );
}
