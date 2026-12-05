import { useId } from "react";
import { AlertTriangle, CloudDownload, RefreshCw } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsNumberRow } from "../../components/settings/SettingsNumberRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import { syncErrorText } from "./errors";
import { useGithubSyncSettings } from "./useGithubSyncSettings";
import "./GithubSyncSettings.css";

export function GithubSyncSettings() {
  const t = useTranslation().settings.githubSync;
  const s = useGithubSyncSettings(t);
  const id = useId();
  const view = s.view;
  const configured = Boolean(view?.configured);
  const lastSync = view?.lastSyncAt
    ? t.syncedAt(new Date(view.lastSyncAt).toLocaleString())
    : t.neverSynced;
  const errorText = s.error || (view?.lastError ? t.lastError(syncErrorText(view.lastError, t)) : "");

  return (
    <div className="github-sync">
      <SettingsGroup title={t.title} footer={t.hint}>
        <div className="github-sync__status">
          <div className="github-sync__status-text">
            <strong>{t.statusTitle}</strong>
            <span>{lastSync}</span>
            {view?.remoteUpdateAvailable && (
              <span className="github-sync__badge"><AlertTriangle size={12} aria-hidden="true" />{t.remoteAvailable}</span>
            )}
            {view && <code>{view.remotePath}</code>}
          </div>
          <div className="github-sync__actions">
            <SettingsLinkButton disabled={s.busy || !configured} onClick={() => s.sync(false)}>
              <RefreshCw size={14} aria-hidden="true" />{s.busy ? t.syncing : t.syncNow}
            </SettingsLinkButton>
            <SettingsLinkButton disabled={s.busy || !configured} onClick={() => s.setConfirmRestore(true)}>
              <CloudDownload size={14} aria-hidden="true" />{t.restore}
            </SettingsLinkButton>
          </div>
        </div>
        {s.message && <p className="github-sync__message" role="status">{s.message}</p>}
        {s.confirmRestore && (
          <div className="github-sync__prompt" role="alert">
            <p>{t.confirmRestore}</p>
            <div className="github-sync__actions">
              <SettingsLinkButton tone="danger" disabled={s.busy}
                onClick={() => { s.setConfirmRestore(false); s.restore(); }}>{t.confirmRestoreAction}</SettingsLinkButton>
              <SettingsLinkButton disabled={s.busy} onClick={() => s.setConfirmRestore(false)}>{t.cancel}</SettingsLinkButton>
            </div>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup title={t.repositoryGroup} footer={t.secretsHint}>
        <SettingsRow
          title={<>{t.repo}<span className="github-sync__required" aria-hidden="true">*</span></>}
          description={t.repoHint}
          labelFor={`${id}-repo`}
        >
          <SettingsInput id={`${id}-repo`} monospace value={s.repo} placeholder="owner/repo"
            aria-required="true" onChange={(event) => s.setRepo(event.target.value)} />
        </SettingsRow>
        <SettingsRow title={t.branch} description={t.branchHint} labelFor={`${id}-branch`}>
          <SettingsInput id={`${id}-branch`} monospace value={s.branch} placeholder="main"
            onChange={(event) => s.setBranch(event.target.value)} />
        </SettingsRow>
        <SettingsRow title={t.folder} description={t.folderHint} labelFor={`${id}-folder`}>
          <SettingsInput id={`${id}-folder`} monospace value={s.folder} placeholder="backup"
            onChange={(event) => s.setFolder(event.target.value)} />
        </SettingsRow>
        <SettingsRow
          title={<>{t.token}<span className="github-sync__required" aria-hidden="true">*</span></>}
          description={t.tokenHint}
          labelFor={`${id}-token`}
        >
          <SettingsInput id={`${id}-token`} type="password" autoComplete="off" value={s.token}
            placeholder={view?.hasToken ? t.tokenSaved : t.tokenPlaceholder}
            aria-required="true" onChange={(event) => s.setToken(event.target.value)} />
        </SettingsRow>
        <div className="github-sync__permissions" role="note">{t.tokenPermissions}</div>
        <SettingsRow title={t.passphrase} description={t.passphraseHint} labelFor={`${id}-passphrase`}>
          <SettingsInput id={`${id}-passphrase`} type="password" autoComplete="off" value={s.passphrase}
            placeholder={view?.hasPassphrase ? t.passphraseSaved : t.passphrasePlaceholder}
            onChange={(event) => s.setPassphrase(event.target.value)} />
        </SettingsRow>
        <SettingsRow title={t.device} description={t.deviceHint} labelFor={`${id}-device`}>
          <SettingsInput id={`${id}-device`} value={s.deviceName}
            onChange={(event) => s.setDeviceName(event.target.value)} />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={t.contentGroup} footer={t.privateOnly}>
        <SettingsToggleRow title={t.auto} description={t.autoHint} checked={s.auto} onChange={s.setAuto} />
        <SettingsNumberRow title={t.interval} description={t.intervalHint} value={s.intervalMinutes}
          min={5} max={1440} unit={t.intervalUnit} disabled={!s.auto} onChange={s.setIntervalMinutes} />
        <SettingsToggleRow title={t.clipboard} description={t.clipboardHint}
          checked={s.includeClipboardHistory} onChange={s.setIncludeClipboardHistory} />
        {configured && (
          <div className="github-sync__save">
            <SettingsLinkButton disabled={s.busy} onClick={() => s.sync(true)}>{t.forceUpload}</SettingsLinkButton>
            <span>{t.forceUploadHint}</span>
          </div>
        )}
        <div className="github-sync__save">
          <SettingsLinkButton disabled={s.busy} onClick={s.save}>{t.save}</SettingsLinkButton>
          <span>{t.saveHint}</span>
        </div>
      </SettingsGroup>

      {errorText && (
        <div className="github-sync__error-toast" role="alert" aria-live="assertive">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{errorText}</span>
        </div>
      )}
    </div>
  );
}
