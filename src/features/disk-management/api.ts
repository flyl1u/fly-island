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

export function openEverythingPath(path: string) {
  return invoke<void>("everything_open_path", { path });
}

export function revealEverythingPath(path: string) {
  return invoke<void>("everything_reveal_path", { path });
}
