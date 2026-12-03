import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Music2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { MediaState } from "./api";
import { MusicEqualizer } from "./MusicEqualizer";
import { MusicIdle } from "./MusicIdle";
import { MusicPageStyleButton } from "./MusicPageStyleButton";
import { MusicPlayerFooter } from "./MusicPlayerFooter";
import { VinylPlayer } from "./vinyl/VinylPlayer";
import { useArtworkTint } from "./useArtworkTint";
import { tintOnLight } from "./artworkTint";
import { LyricsView } from "./lyrics/LyricsView";
import { useLyrics, type LyricsSettings } from "./lyrics/useLyrics";
import { LyricsOffsetControl } from "./lyrics/LyricsOffsetControl";
import { songOffsetKey } from "./lyrics/lrc";
import { suggestsChineseSources } from "./lyrics/chineseHint";
import { useSongOffset } from "./lyrics/useSongOffset";
import "./MusicPlayerPanel.css";
import { hasTimeline } from "./trackClock";
import { useMediaDiagnostics } from "./useMediaDiagnostics";
import { MediaNotice, MediaNoticeButton, useMediaNotice } from "./MediaNotice";
import { useVolumeWheel } from "./useVolumeWheel";
import type { PlayMode } from "./playMode";

const NO_LYRICS = { lyricsFolder: "", lyricsOnline: false, lyricsOffsetMs: 0 };
const VOLUME_REVEAL_MS = 1000;

/** The play-mode menu and a scrolling player notice keep the wheel; elsewhere it sets the volume. */
function keepsOwnWheel(event: WheelEvent): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(".music-mode-menu__popup")) return true;
  const notice = target?.closest<HTMLElement>(".media-notice");
  return Boolean(notice && notice.scrollHeight > notice.clientHeight + 1);
}

type MusicPlayerPanelProps = {
  mediaState: MediaState;
  isTrackChanging: boolean;
  commandError: string | null;
  /** Opens Settings > Music, where lyrics sources are switched on. */
  onOpenSettings: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  /** Moves playback, from the progress bar; without it the bar is read-only. */
  onSeek?: (positionMs: number) => void;
  onCalibrate?: (positionMs: number) => void;
  onSetVolume?: (level: number) => void;
  onSetPlayMode?: (mode: PlayMode) => void;
  /** Where lyrics come from and how far they are moved; without it there are none. */
  lyricsSettings?: LyricsSettings & { lyricsOffsetMs: number };
  /** Classic (cover above centred lyrics) or vinyl (turntable beside a lyrics column). */
  pageStyle?: "classic" | "vinyl";
  onTogglePageStyle?: () => void;
};

/**
 * The music page, drawn straight on the island like the Agent page rather than in a card of its
 * own. The song's cover, title and artist sit at the top; under them the lyrics, when there are
 * any, then a progress bar with elapsed and remaining time and the transport. Without lyrics the
 * cover grows and takes their room. The cover's colours glow softly beneath it, and its accent
 * tints the progress fill and the equalizer. Nothing playing shows its own quiet page (MusicIdle),
 * not an empty player.
 */
export function MusicPlayerPanel({
  mediaState,
  isTrackChanging,
  commandError,
  onOpenSettings,
  onPlayPause,
  onNext,
  onPrevious,
  onSeek,
  onCalibrate,
  onSetVolume,
  onSetPlayMode,
  lyricsSettings = NO_LYRICS,
  pageStyle = "classic",
  onTogglePageStyle,
}: MusicPlayerPanelProps) {
  const t = useTranslation();
  const panelRef = useRef<HTMLElement>(null);
  const [volumeRevealed, setVolumeRevealed] = useState(false);
  const revealTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(revealTimerRef.current), []);
  const revealVolume = useCallback(() => {
    setVolumeRevealed(true);
    window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => setVolumeRevealed(false), VOLUME_REVEAL_MS);
  }, []);
  const handleWheelVolume = useCallback((level: number) => {
    onSetVolume?.(level);
  }, [onSetVolume]);
  const { diagnostics } = useMediaDiagnostics(mediaState.activeSessionId ?? mediaState.sourceApp);
  const currentId = mediaState.activeSessionId ?? mediaState.sourceApp;
  const diagnostic = diagnostics.players.find((player) => player.sourceAppId === currentId)
    ?? (!currentId && !mediaState.title ? diagnostics.players.find((player) => !player.hasSession) : undefined);
  const notice = useMediaNotice(diagnostic);
  const onLyricPosition = !hasTimeline(mediaState) ? onCalibrate : mediaState.canSeek ? onSeek : undefined;
  const isPlaying = mediaState.playbackStatus === "playing";
  const hasTrack = Boolean(mediaState.title);
  useVolumeWheel({
    targetRef: panelRef,
    enabled: hasTrack && Boolean(onSetVolume) && mediaState.volume >= 0,
    volume: mediaState.volume,
    onVolumeChange: handleWheelVolume,
    onFeedback: revealVolume,
    shouldIgnore: keepsOwnWheel,
  });
  const { lines: lyrics, notFound, durationMs: lyricsDurationMs } = useLyrics(mediaState, lyricsSettings);
  const chineseHint = suggestsChineseSources(mediaState, lyricsSettings, notFound);
  const [songOffsetMs, setSongOffsetMs] = useSongOffset(lyrics ? songOffsetKey(mediaState) : null);
  const tint = useArtworkTint(mediaState.thumbnail);
  const source = mediaState.sessions.find((session) => session.id === mediaState.activeSessionId)?.label ?? mediaState.sourceApp;
  const artist = mediaState.artist || t.music.unknownArtist;

  const vinyl = pageStyle === "vinyl" && hasTrack;
  const className = [
    "music-player",
    lyrics ? "music-player--lyrics" : "",
    isPlaying ? "music-player--playing" : "",
    hasTrack ? "" : "music-player--idle",
    vinyl ? "music-player--vinyl" : "",
  ].filter(Boolean).join(" ");
  const style = (tint ? { "--music-tint": tint, "--music-tint-light": tintOnLight(tint) } : undefined) as CSSProperties | undefined;
  // The record already indicates playback, so the vinyl header only needs the player notice.
  const noticeButton = notice.player && <MediaNoticeButton open={notice.open} onClick={notice.toggle} />;
  const aside = (
    <>
      {noticeButton}
      <MusicEqualizer playing={isPlaying} />
    </>
  );
  const detail = chineseHint ? (
    <button className="music-player__lyrics-hint" type="button" aria-label={t.music.lyricsChineseHint.label} onClick={onOpenSettings}>
      {t.music.lyricsChineseHint.text}
    </button>
  ) : (
    <span className="music-player__source">{[mediaState.album, source].filter(Boolean).join(" · ")}</span>
  );
  const lyricsView = (variant: "centered" | "list") => lyrics && (
    <>
      <LyricsView lines={lyrics} mediaState={mediaState} offsetMs={lyricsSettings.lyricsOffsetMs + songOffsetMs}
        wordFillEnabled={lyricsSettings.lyricWordFill === true} onPosition={onLyricPosition} variant={variant} />
      <LyricsOffsetControl offsetMs={songOffsetMs} onChange={setSongOffsetMs} />
    </>
  );

  // A player that reports no length (NetEase Cloud Music) borrows the lyrics source's.
  const footer = (
    <MusicPlayerFooter
      mediaState={mediaState}
      durationMs={mediaState.durationMs > 0 ? mediaState.durationMs : lyricsDurationMs}
      isTrackChanging={isTrackChanging}
      volumeRevealed={volumeRevealed}
      onPlayPause={onPlayPause}
      onNext={onNext}
      onPrevious={onPrevious}
      onSeek={onSeek}
      onSetVolume={onSetVolume}
      onSetPlayMode={onSetPlayMode}
      vinyl={vinyl}
      onTogglePageStyle={onTogglePageStyle}
      onOpenSettings={onOpenSettings}
    />
  );

  return (
    <section ref={panelRef} className={className} style={style} aria-label={t.music.playerLabel}>
      {vinyl ? (
        <VinylPlayer mediaState={mediaState} lyrics={lyricsView("list")} aside={noticeButton || undefined} detail={detail} />
      ) : hasTrack ? (
        <header className="music-player__head">
          <div className="music-player__cover" aria-hidden="true">
            {mediaState.thumbnail && <img className="music-player__glow" src={mediaState.thumbnail} alt="" draggable={false} />}
            <div className="music-player__artwork">
              {mediaState.thumbnail ? <img src={mediaState.thumbnail} alt="" draggable={false} /> : <Music2 size={24} strokeWidth={1.5} absoluteStrokeWidth />}
            </div>
          </div>
          <div className="music-player__meta">
            <span className="music-player__track">{mediaState.title}</span>
            <span className="music-player__artist">{artist}</span>
            {!lyrics && detail}
          </div>
          <div className="music-player__aside">{aside}</div>
        </header>
      ) : (
        <MusicIdle onResume={onPlayPause} />
      )}

      {notice.open && notice.player && <MediaNotice player={notice.player} onClose={notice.close} />}

      {!vinyl && lyrics && <div className="music-player__lyrics">{lyricsView("centered")}</div>}

      {commandError && <p className="music-player__error" role="alert">{t.music.controlFailed}</p>}

      {hasTrack && footer}
      {!hasTrack && onTogglePageStyle && (
        <div className="music-player__controls">
          <MusicPageStyleButton vinyl={pageStyle === "vinyl"} onToggle={onTogglePageStyle} />
        </div>
      )}
    </section>
  );
}
