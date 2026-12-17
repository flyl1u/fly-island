import { type CSSProperties, useState } from "react";
import { Upload } from "lucide-react";
import { QUICK_LINK_TRANSPARENT, quickLinkLetterLayout } from "./quickLinks.ts";
import type { QuickLink } from "./types.ts";
import "./QuickLinkIcon.css";

/** Wide or tall uploads are letterboxed inside the circle instead of being cropped to its edge. */
const WIDE = 1.22;

function initial(name: string): string {
  const value = name.trim();
  if (!value) return "?";
  return [...value][0]?.toUpperCase() ?? "?";
}

/**
 * The lit material behind a tile: a chosen colour becomes a three-stop gradient with a soft
 * top-left light, no colour derives a quiet two-tone tint from the address, and "transparent"
 * leaves the circle clear. Everything is drawn in CSS, so no third-party artwork is involved.
 */
function tileTint(link: QuickLink): CSSProperties {
  if (link.color === QUICK_LINK_TRANSPARENT) return { background: "transparent" };
  if (link.color) {
    return {
      background:
        "radial-gradient(120% 92% at 26% 6%, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0) 56%), " +
        `linear-gradient(152deg, color-mix(in srgb, ${link.color} 84%, #ffffff) 0%, ${link.color} 48%, ` +
        `color-mix(in srgb, ${link.color} 76%, #0a1220) 100%)`,
    };
  }
  const seed = link.url || link.name || "?";
  let hash = 0;
  for (const char of seed) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0;
  const hue = hash % 360;
  return {
    background:
      "radial-gradient(120% 92% at 26% 6%, rgba(255, 255, 255, 0.28), rgba(255, 255, 255, 0) 56%), " +
      `linear-gradient(150deg, hsl(${hue} 58% 64%) 0%, hsl(${hue} 52% 50%) 48%, hsl(${(hue + 22) % 360} 46% 40%) 100%)`,
  };
}

/**
 * A link's tile: either a letter tile (initial or full name on a lit material) or a user-uploaded
 * image on a frosted plate. No icon is fetched or bundled; the user decides what represents a site.
 */
export function QuickLinkIcon({ link, size = 48 }: { link: QuickLink; size?: number }) {
  const source = link.icon?.source === "upload" ? "upload" : "letter";
  const saved = link.icon?.value;
  const [wideFor, setWideFor] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const clear = link.color === QUICK_LINK_TRANSPARENT;
  const classes = `quick-link-icon quick-link-icon--${source}${clear ? " quick-link-icon--clear" : ""}`;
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
    const wide = wideFor === saved;
    return (
      <span className={classes} style={style} aria-hidden="true">
        <img src={saved} width={size} height={size} alt="" draggable={false}
          className={`quick-link-icon__image${wide ? " quick-link-icon__image--wide" : ""}`}
          onLoad={(event) => {
            const image = event.currentTarget;
            if (image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
            const ratio = image.naturalWidth / image.naturalHeight;
            setWideFor(ratio > WIDE || ratio < 1 / WIDE ? saved : null);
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
