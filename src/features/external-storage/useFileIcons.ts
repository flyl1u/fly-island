/** Shell icons for the file list, cached per extension for the whole session. */
import { useEffect, useState } from "react";
import { listExternalFileIcons } from "./api";
import { iconKeyFor, type ExternalEntry } from "./types";

const cache = new Map<string, string>();
/** Keys already requested, so a type Windows cannot draw is not asked for again. */
const asked = new Set<string>();

/**
 * Icons for the entries currently listed. Only unseen extensions reach the host,
 * so paging through folders of the same file types costs one call in total.
 */
export function useFileIcons(entries: readonly ExternalEntry[]): Record<string, string> {
  const [icons, setIcons] = useState<Record<string, string>>(() => Object.fromEntries(cache));

  useEffect(() => {
    const missing: string[] = [];
    for (const entry of entries) {
      const key = iconKeyFor(entry);
      if (cache.has(key) || asked.has(key)) continue;
      asked.add(key);
      missing.push(key);
    }
    if (missing.length === 0) return;
    let cancelled = false;
    void listExternalFileIcons(missing)
      .then((map) => {
        let changed = false;
        for (const [key, value] of Object.entries(map)) {
          if (typeof value === "string" && value.length > 0) {
            cache.set(key, value);
            changed = true;
          }
        }
        if (changed && !cancelled) setIcons(Object.fromEntries(cache));
      })
      .catch(() => {
        // The host may be absent in a web preview; lucide glyphs stay in place.
      });
    return () => { cancelled = true; };
  }, [entries]);

  return icons;
}
