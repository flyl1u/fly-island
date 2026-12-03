import { Music2 } from "lucide-react";

type VinylDiscProps = {
  thumbnail: string | null;
  playing: boolean;
};

/**
 * The record: a soft translucent rim (8% of the radius), the black record that spins with fine
 * grooves, a still sheen across it, and the round cover in its middle (74% of the black record)
 * with a thin dark ring around it. No coloured glow.
 */
export function VinylDisc({ thumbnail, playing }: VinylDiscProps) {
  return (
    <div className="music-vinyl__disc" aria-hidden="true">
      <div
        className={`music-vinyl__rotor${playing ? " music-vinyl__rotor--playing" : ""}`}
      >
        <div className="music-vinyl__label">
          {thumbnail ? (
            <img src={thumbnail} alt="" draggable={false} />
          ) : (
            <Music2 className="music-vinyl__fallback-icon" size={24} strokeWidth={1.5} absoluteStrokeWidth />
          )}
        </div>
      </div>
    </div>
  );
}
