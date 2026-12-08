import { useEffect, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { ShortcutRecordButton } from "../../components/controls/ShortcutRecordButton";
import { ShortcutResetButton } from "../../components/controls/ShortcutResetButton";
import type { IslandSettings } from "../../features/appearance/types";
import { buildShortcutFromEvent } from "../../features/clipboard/shortcut";
import { useClipboardSettings } from "../../features/clipboard/useClipboardSettings";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { useMusicShortcuts } from "../../features/media/useMusicShortcuts";
import { clearWindowTopmost, configureWindowTopmost } from "../../features/window-topmost/api";
import {
  DEFAULT_WINDOW_TOPMOST_SHORTCUT, normalizeExcludedApps, saveWindowTopmostPreferences,
  useWindowTopmostPreferences, type WindowTopmostPreferences,
} from "../../features/window-topmost/preferences";
import { useLocale, useTranslation } from "../../i18n";
import { windowTopmostText } from "../../i18n/sections/settings/windowTopmost";
import { findShortcutOwner } from "./shortcutConflicts";
import { useSettingsShortcutOwners } from "./useSettingsShortcutOwners";

export function WindowTopmostSettingsPage({ settings }: { settings: IslandSettings }) {
  const all = useTranslation();
  const t = windowTopmostText(useLocale().locale);
  const preferences = useWindowTopmostPreferences();
  const [clipboard] = useClipboardSettings();
  const [translation] = useTranslationSettings();
  const [music] = useMusicShortcuts();
  const owners = useSettingsShortcutOwners(settings, clipboard, translation, music);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [excludedDraft, setExcludedDraft] = useState(preferences.excludedApps.join(", "));

  function errorText(cause: unknown) {
    const code = String(cause);
    if (code === "occupied" || code === "invalid" || code === "windowBusy") return t[code];
    return t.unavailable;
  }

  useEffect(() => {
    let alive = true;
    // Also recheck the registered shortcut when coming from an install/enable conflict.
    void configureWindowTopmost(true, preferences).catch((cause: unknown) => {
      if (alive) setError(errorText(cause));
    });
    return () => { alive = false; };
    // Registration on later edits is handled before committing preferences.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(""); setStatus("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : errorText(cause)); }
    finally { setBusy(false); }
  };
  const apply = (patch: Partial<WindowTopmostPreferences>) => void perform(async () => {
    const next = { ...preferences, ...patch };
    const owner = findShortcutOwner(next.shortcut, owners, "window-topmost");
    if (owner) throw new Error(all.settings.shortcuts.taken(next.shortcut, owner));
    await configureWindowTopmost(true, next);
    if (!saveWindowTopmostPreferences(next)) {
      await configureWindowTopmost(true, preferences);
      throw new Error(t.saveFailed);
    }
  });
  const exclusions = preferences.excludedApps.join(", ");

  return <section className="settings-section settings-section--list">
    {error && <p className="settings-group__footer" role="alert">{error}</p>}
    <SettingsGroup title={all.settings.plugins.market.items["window-topmost"].name}
      footer={status ? <span role="status">{status}</span> : null}>
      <SettingsRow title={t.shortcut} description={t.help} control={
        <div className="shortcut-control__actions">
          <ShortcutResetButton label={all.settings.shortcuts.reset(DEFAULT_WINDOW_TOPMOST_SHORTCUT)}
            isDefault={preferences.shortcut === DEFAULT_WINDOW_TOPMOST_SHORTCUT} disabled={busy}
            onReset={() => apply({ shortcut: DEFAULT_WINDOW_TOPMOST_SHORTCUT })} />
          <ShortcutRecordButton shortcut={preferences.shortcut} pressKeysLabel={all.translator.pressShortcut}
            disabled={busy} toShortcut={buildShortcutFromEvent} onRecord={(shortcut) => apply({ shortcut })}
            onInterrupted={() => setError(all.settings.shortcuts.takenElsewhere)} />
        </div>
      } />
      <SettingsToggleRow title={t.border} checked={preferences.showBorder} disabled={busy} onChange={(showBorder) => apply({ showBorder })} />
      <SettingsToggleRow title={t.sound} checked={preferences.playSound} disabled={busy} onChange={(playSound) => apply({ playSound })} />
      <SettingsRow title={t.exclusions} description={t.exclusionHelp} labelFor="window-topmost-excluded"
        control={<SettingsLinkButton disabled={busy || excludedDraft === exclusions}
          onClick={() => {
            const excludedApps = normalizeExcludedApps(excludedDraft);
            setExcludedDraft(excludedApps.join(", "));
            apply({ excludedApps });
          }}>{all.settings.plugins.save}</SettingsLinkButton>}>
        <SettingsInput id="window-topmost-excluded" value={excludedDraft} disabled={busy}
          onChange={(event) => setExcludedDraft(event.currentTarget.value)} />
      </SettingsRow>
      <SettingsRow title={t.clear} control={
        <SettingsLinkButton disabled={busy}
          onClick={() => void perform(async () => { await clearWindowTopmost(); setStatus(t.cleared); })}>{t.clear}</SettingsLinkButton>
      } />
    </SettingsGroup>
  </section>;
}
