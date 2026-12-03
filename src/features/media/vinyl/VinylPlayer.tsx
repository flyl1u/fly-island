import type { ReactNode } from "react";
import { useTranslation } from "../../../i18n";
import type { MediaState } from "../api";
import { Tonearm } from "./Tonearm";
import { VinylDisc } from "./VinylDisc";
import "./VinylPlayer.css";

export type VinylPlayerProps = {
  mediaState: MediaState;
  /** The lyrics column (LyricsView in its list form), or null when the song has none. */
  lyrics: ReactNode | null;
  /** At the top right: the player notice button, when there is one. */
  aside?: ReactNode;
  /** Shown under the artist when there are no lyrics (album and player, or the lyrics hint). */
  detail?: ReactNode;
};

/**
 * The vinyl style of the music page, above the shared progress bar and transport: the turntable
 * on the left (the record spins while playing, the arm rests on it and swings off when paused),
 * the song and its lyrics centred in the column on the right. Without lyrics the song's name
 * grows into their room.
 */
export function VinylPlayer({ mediaState, lyrics, aside, detail }: VinylPlayerProps) {
  const t = useTranslation();
  const isPlaying = mediaState.playbackStatus === "playing";
  const artist = mediaState.artist || t.music.unknownArtist;
  const subtitle = [artist, mediaState.album].filter(Boolean).join(" · ");
  const hasLyrics = lyrics !== null;

  return (
    <div className={`music-vinyl${isPlaying ? " music-vinyl--playing" : ""}${hasLyrics ? "" : " music-vinyl--no-lyrics"}`}>
      <div className="music-vinyl__stage">
        <div className="music-vinyl__turntable">
          <VinylDisc thumbnail={mediaState.thumbnail} playing={isPlaying} />
          <Tonearm playing={isPlaying} />
        </div>
      </div>
      <div className="music-vinyl__info">
        <header className="music-vinyl__head">
          <div className="music-vinyl__meta">
            <span className="music-vinyl__track">{mediaState.title}</span>
            <span className="music-vinyl__sub">{hasLyrics ? subtitle : artist}</span>
            {!hasLyrics && detail}
          </div>
          {aside && <div className="music-vinyl__aside">{aside}</div>}
        </header>
        {hasLyrics && <div className="music-vinyl__lyrics">{lyrics}</div>}
      </div>
    </div>
  );
}
