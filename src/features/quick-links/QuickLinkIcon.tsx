import { type CSSProperties, useState } from "react";
import { Upload } from "lucide-react";
import { QUICK_LINK_TRANSPARENT, quickLinkLetterLayout } from "./quickLinks.ts";
import type { QuickLink } from "./types.ts";
import "./QuickLinkIcon.css";

function initial(name: string): string {
  const value = name.trim();
  if (!value) return "?";
  return [...value][0]?.toUpperCase() ?? "?";
}

/** A tight window reflection at the top-left and a faint caustic bounce along the bottom rim. */
const GLASS_LIGHT =
  "radial-gradient(40% 28% at 30% 14%, rgba(255, 255, 255, 0.46), rgba(255, 255, 255, 0) 72%), " +
  "radial-gradient(62% 34% at 54% 104%, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0) 72%), ";

/** Relative luminance of a #rrggbb colour, to decide whether white ink would wash out. */
function isPale(hex: string): boolean {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return false;
  const [r, g, b] = [1, 2, 3].map((index) => {
    const channel = parseInt(match[index]!, 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.52;
}

/**
 * The lit material behind a tile: a chosen colour becomes a clear three-stop gradient (bright
 * lit crown, saturated body, deep foot) with a tight window reflection, no colour derives a
 * vivid tint from the address, and "transparent" leaves the circle clear. Everything is drawn
 * in CSS, so no third-party artwork is involved.
 */
function tileTint(link: QuickLink): CSSProperties {
  if (link.color === QUICK_LINK_TRANSPARENT) return { background: "transparent" };
  if (link.color) {
    return {
      background:
        GLASS_LIGHT +
        `linear-gradient(154deg, color-mix(in srgb, ${link.color} 76%, #ffffff) 0%, ` +
        `color-mix(in srgb, ${link.color} 94%, transparent) 46%, ` +
        `color-mix(in srgb, ${link.color} 72%, #050a13) 100%)`,
    };
  }
  const seed = link.url || link.name || "?";
  let hash = 0;
  for (const char of seed) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0;
  const hue = hash % 360;
  return {
    background:
      GLASS_LIGHT +
      `linear-gradient(152deg, hsl(${hue} 66% 64%) 0%, hsl(${hue} 60% 50%) 48%, hsl(${(hue + 24) % 360} 54% 38%) 100%)`,
  };
}

/**
 * A link's tile: either a letter tile (initial or full name on a lit material) or a user-uploaded
 * image on a frosted plate. No icon is fetched or bundled; the user decides what represents a site.
 */
export function QuickLinkIcon({ link, size = 48 }: { link: QuickLink; size?: number }) {
  const source = link.icon?.source === "upload" ? "upload" : "letter";
  const saved = link.icon?.value;
  const [loaded, setLoaded] = useState<{ src: string; ratio: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const clear = link.color === QUICK_LINK_TRANSPARENT;
  const pale = source === "letter" && !!link.color && isPale(link.color);
  const classes = `quick-link-icon quick-link-icon--${source}${clear ? " quick-link-icon--clear" : ""}${pale ? " quick-link-icon--ink-dark" : ""}`;
  const style: CSSProperties = {
    width: size, height: size,
    ...(source === "letter" || link.color ? tileTint(link) : {}),
  };

  if (source === "upload") {
    // An empty or unreadable upload slot shows an upload arrow, never a fallback letter.
    if (!saved || failed === saved) {
      return (
        <span className={classes} style={style} aria-hidden="true">
          <Upload size={Math.round(size * 0.46)} strokeWidth={1.7} />
        </span>
      );
    }
    // Cover crop: at 1x the picture fills the tile as a centred 1:1 square; zoom enlarges it and
    // the crop offsets let the editor glide the overflow to choose which part shows.
    const ratio = loaded?.src === saved ? loaded.ratio : 0;
    const zoom = link.icon?.zoom ?? 1;
    const offsetX = link.icon?.offsetX ?? 0;
    const offsetY = link.icon?.offsetY ?? 0;
    const coverWidth = ratio >= 1 ? size * ratio : size;
    const coverHeight = ratio > 0 && ratio < 1 ? size / ratio : size;
    const width = coverWidth * zoom;
    const height = coverHeight * zoom;
    const shiftX = Math.max(0, (width - size) / 2);
    const shiftY = Math.max(0, (height - size) / 2);
    return (
      <span className={classes} style={style} aria-hidden="true">
        <img src={saved} alt="" draggable={false}
          className="quick-link-icon__image"
          style={{
            width, height,
            left: -shiftX + offsetX * shiftX,
            top: -shiftY + offsetY * shiftY,
            opacity: ratio > 0 ? 1 : 0,
          }}
          onLoad={(event) => {
            const image = event.currentTarget;
            if (image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
            setLoaded({ src: saved, ratio: image.naturalWidth / image.naturalHeight });
          }}
          onError={() => setFailed(saved)} />
      </span>
    );
  }

  const full = saved === "full";
  if (!full) {
    return (
      <span className={classes} style={{ ...style, fontSize: Math.round(size * 0.45) }} aria-hidden="true">
        {initial(link.name)}
      </span>
    );
  }
  // The whole name: lines are split here, so the last row never carries a stray character. The
  // inset is computed in pixels from the tile size: a percentage padding would resolve against
  // the parent's width, which swells the icon inside wide containers (the editor header).
  const { fontSize, lines } = quickLinkLetterLayout(size, link.name);
  return (
    <span className={`${classes} quick-link-icon--letter-full`}
      style={{ ...style, fontSize, padding: size * 0.15 }} aria-hidden="true">
      {lines.map((line, index) => <span key={index} className="quick-link-icon__line">{line}</span>)}
    </span>
  );
}
