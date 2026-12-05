import { invoke } from "@tauri-apps/api/core";

/** Mirrors github_sync/model.rs::View. Secrets never come back, only whether they are saved. */
export type GithubSyncView = {
  configured: boolean;
  repo: string;
  branch: string;
  folder: string;
  hasToken: boolean;
  hasPassphrase: boolean;
  auto: boolean;
  intervalMinutes: number;
  includeClipboardHistory: boolean;
  deviceName: string;
  lastSyncAt: string | null;
  remoteUpdateAvailable: boolean;
  lastError: string | null;
  remotePath: string;
};

/** Mirrors github_sync/model.rs::Outcome. */
export type GithubSyncOutcome = {
  action: "uploaded" | "uploadedWithConflict" | "remoteUpdateAvailable" | "upToDate" | "disabled" | "idle" | "error";
  conflictPath: string | null;
  bytes: number;
};

export type GithubSyncInput = {
  repo: string;
  branch: string;
  folder: string;
  /** Empty keeps the saved token. */
  token?: string;
  /** Empty keeps the saved passphrase. */
  passphrase?: string;
  auto: boolean;
  intervalMinutes: number;
  includeClipboardHistory: boolean;
  deviceName: string;
};

export function getGithubSync() {
  return invoke<GithubSyncView>("github_sync_get");
}

export function saveGithubSync(input: GithubSyncInput) {
  return invoke<GithubSyncView>("github_sync_save", { input });
}

export function syncGithubNow(localStorage: Record<string, string>, forceUpload = false) {
  return invoke<GithubSyncOutcome>("github_sync_now", { localStorage, forceUpload });
}

export function autoTickGithubSync(localStorage: Record<string, string>) {
  return invoke<GithubSyncOutcome>("github_sync_auto_tick", { localStorage });
}

export function restoreGithubSync(localStorage: Record<string, string>, force = false) {
  return invoke<void>("github_sync_restore", { localStorage, force });
}
