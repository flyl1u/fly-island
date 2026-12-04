import { useId, type ReactNode } from "react";
import { weatherCondition, type WeatherCondition } from "./model";

// Full-colour weather glyphs on a 24px grid, drawn for the collapsed island: a warm sun, a soft
// two-tone cloud with a thin outline (so it still reads on the light island), blue rain, pale
// blue snow and a yellow bolt. The palette stays the same in both themes.
const CLOUD = "M7.2 18.5H17a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.1 9.9a4.3 4.3 0 0 0 .1 8.6Z";
const RAIN = "#4ea6ff";
const SNOW = "#9fd6ff";
const BOLT = "#ffc93d";
const FOG = "#a9b4c4";

function Sun({ id, cx = 12, cy = 12, r = 4.4, rays = 9.4 }: { id: string; cx?: number; cy?: number; r?: number; rays?: number }) {
  const inner = r + 2;
  return (
    <g>
      <g stroke="#ffb627" strokeWidth={1.7} strokeLinecap="round">
        {Array.from({ length: 8 }, (_, index) => {
          const angle = (index * Math.PI) / 4;
          const [x, y] = [Math.cos(angle), Math.sin(angle)];
          return <line key={index} x1={cx + x * inner} y1={cy + y * inner} x2={cx + x * rays} y2={cy + y * rays} />;
        })}
      </g>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-sun)`} />
    </g>
  );
}

function Cloud({ id, transform, dark = false }: { id: string; transform?: string; dark?: boolean }) {
  return (
    <path
      d={CLOUD}
      transform={transform}
      fill={`url(#${id}-${dark ? "storm" : "cloud"})`}
      stroke={dark ? "#7d8a9e" : "#97a4b6"}
      strokeOpacity={0.7}
      strokeWidth={0.8}
      strokeLinejoin="round"
    />
  );
}

/** Slanted drops under a raised cloud; `short` draws drizzle. */
function Drops({ xs, short = false, color = RAIN }: { xs: number[]; short?: boolean; color?: string }) {
  const length = short ? 1.4 : 3;
  return (
    <g stroke={color} strokeWidth={1.8} strokeLinecap="round">
      {xs.map((x, index) => {
        const top = short && index % 2 === 1 ? 19.6 : 17.4;
        return <line key={x} x1={x} y1={top} x2={x - length / 3} y2={top + length} />;
      })}
    </g>
  );
}

function Flakes({ points }: { points: [number, number][] }) {
  return (
    <g fill={SNOW} stroke="#6fb8ea" strokeWidth={0.5}>
      {points.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={1.25} />)}
    </g>
  );
}

const RAISED = "translate(0 -2.6)";
const SMALL_RAISED = "translate(3.2 -0.4) scale(0.84)";

function drawing(condition: WeatherCondition, id: string): ReactNode {
  switch (condition) {
    case "clear":
      return <Sun id={id} />;
    case "partlyCloudy":
      return <>
        <Sun id={id} cx={8.6} cy={8.4} r={3.5} rays={7.4} />
        <Cloud id={id} transform="translate(3 3) scale(0.85)" />
      </>;
    case "cloudy":
    case "unknown":
      return <>
        <Cloud id={id} transform="translate(6.2 -1.6) scale(0.7)" dark />
        <Cloud id={id} transform="translate(-0.6 1.2)" />
      </>;
    case "fog":
      return <>
        <Cloud id={id} transform={RAISED} />
        <g stroke={FOG} strokeWidth={1.7} strokeLinecap="round">
          <line x1={4.5} y1={18.4} x2={17} y2={18.4} />
          <line x1={7.5} y1={21.4} x2={19.5} y2={21.4} />
        </g>
      </>;
    case "drizzle":
      return <><Cloud id={id} transform={RAISED} /><Drops xs={[8.4, 12.2, 16]} short /></>;
    case "rain":
      return <><Cloud id={id} transform={RAISED} /><Drops xs={[8.4, 12.2, 16]} /></>;
    case "showers":
      return <>
        <Sun id={id} cx={7.4} cy={6.6} r={3} rays={6.3} />
        <Cloud id={id} transform={SMALL_RAISED} />
        <Drops xs={[9.6, 13.2, 16.8]} />
      </>;
    case "freezingRain":
      return <>
        <Cloud id={id} transform={RAISED} />
        <Drops xs={[8.4, 16]} />
        <Flakes points={[[12.2, 19]]} />
      </>;
    case "snow":
      return <><Cloud id={id} transform={RAISED} /><Flakes points={[[8, 18.4], [12.2, 20.6], [16.4, 18.4]]} /></>;
    case "snowShowers":
      return <>
        <Sun id={id} cx={7.4} cy={6.6} r={3} rays={6.3} />
        <Cloud id={id} transform={SMALL_RAISED} />
        <Flakes points={[[9.6, 18.6], [13.4, 20.8], [17.2, 18.6]]} />
      </>;
    case "thunderstorm":
      return <>
        <Cloud id={id} transform={RAISED} dark />
        <path d="M12.9 13.6 9.6 18.5h2.7l-1.1 4.1 4.2-5.6h-2.8l1.5-3.4Z" fill={BOLT} stroke="#e39a12" strokeWidth={0.6} strokeLinejoin="round" />
      </>;
  }
}

export function WeatherIcon({ code, size = 18 }: { code: number; size?: number }) {
  const id = `weather-${useId().replace(/:/g, "")}`;
  return (
    <svg className="weather-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-sun`} cx="0.38" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#ffe58a" />
          <stop offset="1" stopColor="#ffab1f" />
        </radialGradient>
        <linearGradient id={`${id}-cloud`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d4dde9" />
        </linearGradient>
        <linearGradient id={`${id}-storm`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c9d2de" />
          <stop offset="1" stopColor="#8f9cb0" />
        </linearGradient>
      </defs>
      {drawing(weatherCondition(code), id)}
    </svg>
  );
}
