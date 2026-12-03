import { useId } from "react";

type TonearmProps = {
  playing: boolean;
};

/**
 * The tonearm, in the turntable's 200 x 256 space: the record (radius 100) is centred at
 * (100, 155.5) and the pivot sits straight above it at (100, 11). The arm is one even white rod
 * that runs almost straight down, bends towards the lower right and ends in a short connector
 * and a square cartridge. Playing, the cartridge rests on the record's upper-right groove band
 * (0.77 of its radius out); paused, the whole arm swings 35° back about the pivot, off the record.
 */
export function Tonearm({ playing }: TonearmProps) {
  // useId() contains ":" or "«»", which are not safe inside url(#…).
  const connector = `music-vinyl-connector-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg
      className={`music-vinyl__tonearm${playing ? " music-vinyl__tonearm--playing" : ""}`}
      viewBox="0 0 200 256"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={connector} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="music-vinyl__connector-start" />
          <stop offset="1" className="music-vinyl__connector-end" />
        </linearGradient>
      </defs>
      <g className="music-vinyl__tonearm-arm">
        <path className="music-vinyl__tonearm-rod" d="M 100 11 L 110.45 53.46 Q 112.6 62.2 119.18 68.34 L 138.7 86.2" />
        <g transform="translate(138.7 86.2) rotate(42.6)">
          <rect className="music-vinyl__tonearm-slot" x="-5" y="-0.55" width="3.6" height="1.1" rx="0.55" />
          <rect x="0" y="-3.1" width="10" height="6.2" rx="0.8" fill={`url(#${connector})`} />
          <rect className="music-vinyl__tonearm-head" x="10" y="-4.7" width="11" height="9.4" rx="1.6" />
          <path className="music-vinyl__tonearm-groove" d="M 14.5 -1.9 H 19.5 M 14.5 1.9 H 19.5" />
        </g>
      </g>
      <circle className="music-vinyl__pivot-halo" cx="100" cy="11" r="8.7" />
      <circle className="music-vinyl__pivot" cx="100" cy="11" r="5.1" />
      <circle className="music-vinyl__pivot-dot" cx="100" cy="11" r="1.9" />
    </svg>
  );
}
