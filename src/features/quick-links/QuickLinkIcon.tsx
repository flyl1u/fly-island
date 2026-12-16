import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen, Briefcase, Camera, Code2, Coffee, Gamepad2, Globe2, Heart,
  Music2, Plane, ShoppingBag, Star, Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { QUICK_LINK_GLYPHS, QUICK_LINK_TRANSPARENT, quickLinkLetterLayout, type QuickLinkGlyph } from "./quickLinks.ts";
import { hostnameOf, logoUrlFor } from "./logoLookup.ts";
import { packedSiteIcon } from "./siteIconAssets.ts";
import { SHARP_EDGE, sharpestSiteIcon, siteIcons } from "./siteIcons.ts";
import type { QuickLink } from "./types.ts";
import "./QuickLinkIcon.css";

const GLYPH_ICONS: Readonly<Record<QuickLinkGlyph, LucideIcon>> = {
  globe: Globe2, star: Star, heart: Heart, shopping: ShoppingBag, music: Music2, book: BookOpen,
  code: Code2, briefcase: Briefcase, camera: Camera, plane: Plane, coffee: Coffee, game: Gamepad2,
};

export const QUICK_LINK_GLYPH_LIST: readonly QuickLinkGlyph[] = QUICK_LINK_GLYPHS;

/** Wide or tall marks are letterboxed inside the circle instead of being cropped to its edge. */
const WIDE = 1.22;

function initial(name: string): string {
  const value = name.trim();
  if (!value) return "?";
  return [...value][0]?.toUpperCase() ?? "?";
}

/**
 * A link's tile picture: the site's own high-resolution icon (the address stored with the link,
 * then the keyless brand mark), an uploaded image, a built-in glyph, or the name's initial.
 *
 * Every tile is a circle. A mark that only exists as a 16–32px favicon is swapped for the sharper
 * one the icon services keep, once that lookup answers — the tile paints first and sharpens later.
 */
export function QuickLinkIcon({ link, size = 48 }: { link: QuickLink; size?: number }) {
  const source = link.icon?.source ?? "site";
  const saved = link.icon?.value;
  const domain = hostnameOf(link.url);
  const brand = logoUrlFor(domain);
  /** The mark that ships with the plugin: no network, and sharp at every tile size. */
  const pack = packedSiteIcon(domain);

  // Failures walk down the chain instead of emptying the tile. A bundled mark goes first, so a link
  // whose stored address points at a 32px favicon still paints sharp without waiting for a lookup.
  const chain = useMemo(() => {
    if (source !== "site") return [];
    const list: string[] = [];
    if (pack) list.push(pack);
    if (saved && /^https?:\/\//i.test(saved) && !list.includes(saved)) list.push(saved);
    if (brand && !list.includes(brand)) list.push(brand);
    return list;
  }, [source, saved, brand, pack]);

  const [attempt, setAttempt] = useState(0);
  const [sharper, setSharper] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  /** The picture on screen is smaller than a sharp tile needs, so a lookup is worth its cost. */
  const [blurry, setBlurry] = useState(false);
  /** Upgrades that would not load, so the tile does not retry them in a loop. */
  const broken = useRef(new Set<string>());
  useEffect(() => {
    setAttempt(0);
    setSharper(null);
    setWide(false);
    setBlurry(false);
  }, [chain]);

  // A site that only publishes a small favicon gets the icon services' larger artwork instead.
  // The lookup only starts once the tile has painted something small: a sharp mark costs nothing.
  useEffect(() => {
    if (source !== "site" || sharper || !blurry) return;
    let active = true;
    void siteIcons(link.url).then(async (list) => {
      if (!active) return;
      const own = list.find((icon) => icon.url !== brand);
      // The site itself already carries a mark this sharp: nothing to upgrade.
      if (own && own.score >= SHARP_EDGE) return;
      const found = await sharpestSiteIcon(link.url);
      if (!active || !found) return;
      // Only replace the tile with something measurably better than what it can show now.
      if (found.url !== chain[attempt] && found.score > (own?.score ?? 0) && !broken.current.has(found.url)) {
        setSharper(found.url);
      }
    });
    return () => { active = false; };
  }, [source, link.url, sharper, blurry, chain, attempt, brand]);

  const clear = link.color === QUICK_LINK_TRANSPARENT;
  const style = {
    width: size, height: size, backgroundColor: clear ? "transparent" : link.color || undefined,
  } as const;
  const classes = `quick-link-icon quick-link-icon--${source}${clear ? " quick-link-icon--clear" : ""}`;

  const picture = (src: string) => (
    <img src={src} width={size} height={size} alt="" draggable={false}
      className={wide ? "quick-link-icon__image quick-link-icon__image--wide" : "quick-link-icon__image"}
      onLoad={(event) => {
        const image = event.currentTarget;
        if (image.naturalWidth > 0 && image.naturalHeight > 0) {
          const ratio = image.naturalWidth / image.naturalHeight;
          setWide(ratio > WIDE || ratio < 1 / WIDE);
          setBlurry(Math.min(image.naturalWidth, image.naturalHeight) < SHARP_EDGE);
        }
      }}
      onError={() => {
        // An upgrade that will not load falls back to the address the tile already had.
        if (sharper) { broken.current.add(sharper); setSharper(null); }
        else setAttempt((value) => value + 1);
      }} />
  );

  if (source === "site") {
    const target = sharper ?? chain[attempt];
    if (target) return <span className={classes} style={style} aria-hidden="true">{picture(target)}</span>;
  }
  if (source === "upload") {
    if (saved) return <span className={classes} style={style} aria-hidden="true">{picture(saved)}</span>;
    // Empty upload slot: show an upload arrow, never the site's initial.
    return <span className={classes} style={style} aria-hidden="true"><Upload size={Math.round(size * 0.5)} strokeWidth={1.8} /></span>;
  }
  if (source === "glyph") {
    const glyph = saved as QuickLinkGlyph | undefined;
    const Icon = (glyph && GLYPH_ICONS[glyph]) || Globe2;
    return <span className={classes} style={style} aria-hidden="true"><Icon size={Math.round(size * 0.52)} strokeWidth={1.9} /></span>;
  }
  const full = saved === "full";
  if (!full) {
    return <span className={classes} style={style} aria-hidden="true">{initial(link.name)}</span>;
  }
  // The whole name: the lines are split here, so the last row never carries a stray character.
  // The inset is computed in pixels from the tile size: a percentage padding would resolve
  // against the parent's width, which swells the icon inside wide containers (the editor header).
  const { fontSize, lines } = quickLinkLetterLayout(size, link.name);
  return (
    <span className={`${classes} quick-link-icon--letter-full`}
      style={{ ...style, fontSize, padding: size * 0.15 }} aria-hidden="true">
      {lines.map((line, index) => <span key={index} className="quick-link-icon__line">{line}</span>)}
    </span>
  );
}
