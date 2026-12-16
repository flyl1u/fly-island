import { packedDomainFor } from "./siteIconPack.ts";

/**
 * The bundled marks, resolved once through Vite. They are the fastest and steadiest answer a tile
 * can get: no page crawl, no CORS, no icon service, and 180px is enough that a 48px circle is sharp
 * at 2× density.
 *
 * Empty in a browser build without the asset step? No — the glob is resolved at build time, so the
 * map is the same in both, and a site outside the pack simply falls through to the live lookups.
 */
const FILES = import.meta.glob<string>("../../assets/quick-links/site-icons/*.png", {
  eager: true, query: "?url", import: "default",
});

const BY_DOMAIN = new Map<string, string>();
for (const [path, url] of Object.entries(FILES)) {
  const file = path.split("/").pop() ?? "";
  BY_DOMAIN.set(file.replace(/\.png$/, ""), url);
}

/** The bundled mark for a host, or "" when the site is not in the pack. */
export function packedSiteIcon(host: string): string {
  const domain = packedDomainFor(host);
  return domain ? BY_DOMAIN.get(domain) ?? "" : "";
}
