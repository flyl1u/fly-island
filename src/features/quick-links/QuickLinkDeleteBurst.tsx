import type { CSSProperties } from "react";
import type { QuickLink } from "./types.ts";
import "./QuickLinkDeleteBurst.css";

type Particle = {
  sx: number;
  sy: number;
  dx: number;
  dy: number;
  size: number;
  rot: number;
  delay: number;
  duration: number;
  tone: number;
};

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 48 deterministic particles of the tile: start offset inside the circle, outward drift and spin. */
function particlesFor(seed: string, count = 48): Particle[] {
  let state = hashSeed(seed) || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + (random() - 0.5) * 0.9;
    const start = 2 + random() * 22;
    const travel = 24 + random() * 36;
    return {
      sx: Math.cos(angle) * start,
      sy: Math.sin(angle) * start,
      dx: Math.cos(angle) * travel + (random() - 0.5) * 16,
      dy: Math.sin(angle) * travel - 4 + random() * 16,
      size: 2.2 + random() * 3.8,
      rot: (random() - 0.5) * 300,
      delay: random() * 80,
      duration: 360 + random() * 210,
      tone: index % 3 === 0 ? 1 : 0,
    };
  });
}

/** The tile breaking into small coloured particles that scatter and fade when it is deleted. */
export function QuickLinkDeleteBurst({ link }: { link: QuickLink }) {
  const particles = particlesFor(`${link.id}:${link.url}`);
  const color = link.color && link.color !== "transparent" ? link.color : "var(--color-accent)";
  return (
    <span className="quick-links-tile__burst" aria-hidden="true" style={{ "--burst-color": color } as CSSProperties}>
      <span className="quick-links-tile__burst-ring" />
      {particles.map((particle, index) => (
        <span
          key={index}
          className={`quick-links-tile__particle${particle.tone === 1 ? " quick-links-tile__particle--soft" : ""}`}
          style={{
            "--sx": `${particle.sx.toFixed(1)}px`,
            "--sy": `${particle.sy.toFixed(1)}px`,
            "--dx": `${particle.dx.toFixed(1)}px`,
            "--dy": `${particle.dy.toFixed(1)}px`,
            "--size": `${particle.size.toFixed(1)}px`,
            "--rot": `${particle.rot.toFixed(0)}deg`,
            "--delay": `${particle.delay.toFixed(0)}ms`,
            "--duration": `${particle.duration.toFixed(0)}ms`,
          } as CSSProperties}
        />
      ))}
    </span>
  );
}
