import { invoke } from "@tauri-apps/api/core";

export type EverythingHit = {
  path: string;
  name: string;
  isDir: boolean;
  /** Bytes; 0 for folders or unknown sizes. */
  size: number;
  /** Last-modified time as Unix milliseconds; 0 when unknown. */
  modifiedMs: number;
};

export type EverythingSnapshot = {
  results: EverythingHit[];
  /** Total hits Everything found before our limit. */
  total: number;
};

/** Asks the locally installed Everything for full paths matching its own syntax. */
export function searchEverything(query: string, maxResults = 50) {
  return invoke<EverythingSnapshot>("everything_search", { query, maxResults });
}

/** Filesystem identity from everything::everything_inspect_path. */
export type CheckedHit = { hit: EverythingHit; identity: string };

export function inspectEverythingPath(hit: EverythingHit) {
  return invoke<string>("everything_inspect_path", { hit });
}

export function openEverythingPath(checked: CheckedHit) {
  return invoke<void>("everything_open_path", { ...checked });
}

export function revealEverythingPath(checked: CheckedHit) {
  return invoke<void>("everything_reveal_path", { ...checked });
}
