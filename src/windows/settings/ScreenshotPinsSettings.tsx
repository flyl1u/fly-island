import { useEffect, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { pinCount, pinFromClipboard, pinsCloseAll, pinsHideAll, pinsShowAll } from "../../features/screenshot/api";
import { updateScreenshotSettings, useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { useTranslation } from "../../i18n";

export function ScreenshotPinsSettings() {
  const t = useTranslation().screenshot.plugin;
  const settings = useScreenshotSettings();
  const [pinTotal, setPinTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void pinCount().then((count) => { if (alive) setPinTotal(count); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); } catch { /* native errors surface through the failed action itself */ } finally { setBusy(false); }
  };
  return (
    <SettingsGroup title={t.pins} footer={t.pinsHint}>
      <SettingsRow title={t.pins} control={<span className="screenshot-plugin-pins-count">{t.pinsCount(pinTotal)}</span>} />
      <SettingsToggleRow title={t.hidePinsOnCapture} description={t.hidePinsOnCaptureHint}
        checked={settings.hidePinsOnCapture}
        onChange={(hidePinsOnCapture) => updateScreenshotSettings({ hidePinsOnCapture })} />
      <SettingsRow title={t.pinFromClipboardAction} description={t.pinFromClipboardHint} control={
        <SettingsLinkButton disabled={busy} onClick={() => void run(async () => { await pinFromClipboard(); setPinTotal(await pinCount()); })}>
          {t.pinFromClipboardAction}
        </SettingsLinkButton>
      } />
      <SettingsRow title={t.pinsShowAll} control={
        <div className="screenshot-plugin-pins-actions">
          <SettingsLinkButton disabled={busy} onClick={() => void run(async () => { await pinsShowAll(); setPinTotal(await pinCount()); })}>{t.pinsShowAll}</SettingsLinkButton>
          <SettingsLinkButton disabled={busy} onClick={() => void run(async () => { await pinsHideAll(); setPinTotal(await pinCount()); })}>{t.pinsHideAll}</SettingsLinkButton>
          <SettingsLinkButton disabled={busy} onClick={() => void run(async () => { await pinsCloseAll(); setPinTotal(0); })}>{t.pinsCloseAll}</SettingsLinkButton>
        </div>
      } />
    </SettingsGroup>
  );
}
