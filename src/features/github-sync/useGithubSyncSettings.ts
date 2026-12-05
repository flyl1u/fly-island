import { useCallback, useEffect, useRef, useState } from "react";
import { collectConfigStorage } from "../config-transfer";
import type { SettingsGithubSyncText } from "../../i18n/sections/settings/githubSync";
import { getGithubSync, restoreGithubSync, saveGithubSync, syncGithubNow, type GithubSyncView } from "./api";
import { outcomeText, syncErrorText } from "./errors";

export function useGithubSyncSettings(t: SettingsGithubSyncText) {
  const [view, setView] = useState<GithubSyncView | null>(null);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [folder, setFolder] = useState("");
  const [token, setToken] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [auto, setAuto] = useState(true);
  const [intervalMinutes, setIntervalMinutes] = useState(10);
  const [includeClipboardHistory, setIncludeClipboardHistory] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmRestore, setConfirmRestore] = useState(false);
  const initialized = useRef(false);

  const apply = useCallback((next: GithubSyncView) => {
    setView(next);
    if (initialized.current) return;
    initialized.current = true;
    setRepo(next.repo);
    setBranch(next.branch);
    setFolder(next.folder);
    setAuto(next.auto);
    setIntervalMinutes(next.intervalMinutes);
    setIncludeClipboardHistory(next.includeClipboardHistory);
    setDeviceName(next.deviceName);
  }, []);

  const refresh = useCallback(async () => {
    apply(await getGithubSync());
  }, [apply]);

  useEffect(() => {
    void refresh().catch((reason) => setError(syncErrorText(reason, t)));
  }, [refresh, t]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await action(); } catch (reason) { setError(syncErrorText(reason, t)); }
    finally { setBusy(false); }
  };

  const save = () => void run(async () => {
    if (!repo.trim()) throw new Error("githubSync:repoRequired");
    if (!token.trim() && !view?.hasToken) throw new Error("githubSync:tokenRequired");
    const next = await saveGithubSync({
      repo, branch, folder,
      token: token.trim() || undefined,
      passphrase: passphrase.trim() || undefined,
      auto, intervalMinutes, includeClipboardHistory, deviceName,
    });
    setView(next);
    setToken("");
    setPassphrase("");
    setMessage(t.saved);
  });

  const sync = (forceUpload = false) => void run(async () => {
    const history = view?.includeClipboardHistory ?? includeClipboardHistory;
    const outcome = await syncGithubNow(collectConfigStorage(history), forceUpload);
    setMessage(outcomeText(outcome, t));
    await refresh();
  });

  const restore = () => void run(async () => {
    const history = view?.includeClipboardHistory ?? includeClipboardHistory;
    await restoreGithubSync(collectConfigStorage(history), true);
  });

  return {
    view, repo, setRepo, branch, setBranch, folder, setFolder,
    token, setToken, passphrase, setPassphrase,
    auto, setAuto, intervalMinutes, setIntervalMinutes,
    includeClipboardHistory, setIncludeClipboardHistory,
    deviceName, setDeviceName, busy, message, error, confirmRestore, setConfirmRestore,
    save, sync, restore,
  };
}
