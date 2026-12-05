import type { SettingsGithubSyncText } from "../../i18n/sections/settings/githubSync";
import type { GithubSyncOutcome } from "./api";

function rawMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

export function syncErrorText(error: unknown, t: SettingsGithubSyncText): string {
  const raw = rawMessage(error);
  if (raw === "githubSync:notConfigured") return t.needConfig;
  if (raw === "githubSync:repoRequired") return t.repoRequired;
  if (raw === "githubSync:tokenRequired") return t.tokenRequired;
  if (raw === "githubSync:tokenMissing") return t.tokenMissing;
  if (raw === "githubSync:publicRepo") return t.publicRepo;
  if (raw === "githubSync:noWrite") return t.noWrite;
  if (raw === "githubSync:badRepo" || raw === "githubSync:badBranch" || raw === "githubSync:badFolder"
    || raw === "githubSync:badSecret") return t.badInput;
  if (raw === "githubSync:sameSecret") return t.sameSecret;
  if (raw === "githubSync:keyring") return t.keyring;
  if (raw === "githubSync:passphraseMissing") return t.passphraseMissing;
  if (raw === "githubSync:passphraseWrong") return t.passphraseWrong;
  if (raw === "githubSync:remoteCorrupt" || raw === "githubSync:badResponse") return t.remoteCorrupt;
  if (raw === "githubSync:localChanges") return t.localChanges;
  if (raw === "githubSync:http401") return t.http401;
  if (raw.startsWith("githubSync:http403")) return t.http403;
  if (raw === "githubSync:http404") return t.http404;
  if (raw === "githubSync:rateLimited") return t.rateLimited;
  if (raw === "githubSync:tooLarge" || raw === "githubSync:firstBackupTooLarge") return t.tooLarge;
  if (raw === "githubSync:conflict") return t.conflict;
  if (raw.startsWith("githubSync:network:") || raw.startsWith("githubSync:proxy:")) return t.network;
  return t.failed(raw.replace(/^githubSync:/, ""));
}

export function outcomeText(outcome: GithubSyncOutcome, t: SettingsGithubSyncText): string {
  switch (outcome.action) {
    case "uploaded": return t.uploaded;
    case "uploadedWithConflict": return t.uploadedWithConflict(outcome.conflictPath ?? "");
    case "remoteUpdateAvailable": return t.remoteAvailableAction;
    case "upToDate": return t.upToDate;
    case "disabled":
    case "idle":
    case "error": return "";
  }
}
