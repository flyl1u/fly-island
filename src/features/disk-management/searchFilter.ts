import type { EverythingHit } from "./api.ts";

/** Uppercase drive letter of an absolute Windows path, or "" when unrecognisable. */
export function driveLetter(path: string): string {
  const match = /^([A-Za-z]):[\\/]/.exec(path);
  return match ? match[1].toUpperCase() : "";
}

/** Keeps only hits on the volumes belonging to the current sub-feature tab. */
export function filterByDrives(hits: EverythingHit[], letters: readonly string[]): EverythingHit[] {
  const allowed = new Set(letters.map((letter) => letter.toUpperCase()));
  return hits.filter((hit) => allowed.has(driveLetter(hit.path)));
}
