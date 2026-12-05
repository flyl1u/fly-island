import { readJson, readString, writeJson, writeString } from "../../lib/storage.ts";
// Whether the community invite was seen: until the user first clicks the island's settings button,
// About in the sidebar or the group row, those carry a red dot. Never reset, upgrades included.
export const COMMUNITY_INVITE_SEEN_KEY = "fly-island-community-invite-seen";

/** Told within the window that opened the group; other windows get a storage event. */
export const COMMUNITY_INVITE_SEEN_EVENT = "fly-island-community-invite-seen";

export function loadCommunityInviteSeen(): boolean {
  return readString(COMMUNITY_INVITE_SEEN_KEY) === "true";
}

export function saveCommunityInviteSeen() {
  if (writeString(COMMUNITY_INVITE_SEEN_KEY, "true")) window.dispatchEvent(new Event(COMMUNITY_INVITE_SEEN_EVENT));
}

// Whether the island checks, downloads and installs updates by itself; on unless turned off.
export const AUTO_UPDATE_KEY = "fly-island-auto-update";

export function loadAutoUpdate(): boolean {
  return readString(AUTO_UPDATE_KEY) !== "false";
}

export function saveAutoUpdate(enabled: boolean) {
  return writeString(AUTO_UPDATE_KEY, enabled ? "true" : "false");
}

// GitHub 加速：镜像开关与固定站点。默认开启并按顺序回退；固定站点后只回退到该站点。
export const GITHUB_MIRROR_KEY = "fly-island-github-mirror";

export type GithubMirrorPolicy = {
  enabled: boolean;
  /** `null`: fall back through sites in order. Otherwise the full site address, such as `https://gh-proxy.com`. */
  site: string | null;
};

export function loadGithubMirrorPolicy(): GithubMirrorPolicy {
  const raw = readJson(GITHUB_MIRROR_KEY);
  if (raw && typeof raw === "object") {
    const value = raw as Record<string, unknown>;
    if (typeof value.enabled === "boolean") {
      return { enabled: value.enabled, site: typeof value.site === "string" ? value.site : null };
    }
  }
  return { enabled: true, site: null };
}

export function saveGithubMirrorPolicy(policy: GithubMirrorPolicy) {
  return writeJson(GITHUB_MIRROR_KEY, policy);
}

