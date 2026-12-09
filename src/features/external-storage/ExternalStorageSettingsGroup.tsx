import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsNumberRow } from "../../components/settings/SettingsNumberRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import { clearIgnored, setPreferences } from "./store";
import { useExternalStorage } from "./useExternalStorage";

/** Standalone settings page declared by the External Storage plugin. */
export function ExternalStorageSettingsGroup() {
  const t = useTranslation().externalStorage.settings;
  const state = useExternalStorage();
  const ignored = state.ignoredIds.length;
  return (
    <>
      <SettingsGroup title={t.title}>
        <SettingsToggleRow title={t.autoOpen} description={t.autoOpenHint}
          checked={state.preferences.autoOpen}
          onChange={(autoOpen) => setPreferences({ autoOpen })} />
        <SettingsNumberRow title={t.defaultSnooze} description={t.defaultSnoozeHint}
          value={state.preferences.snoozeMinutes} min={1} max={30}
          onChange={(snoozeMinutes) => setPreferences({ snoozeMinutes })} />
        <SettingsNumberRow title={t.maxRows} description={t.maxRowsHint}
          value={state.preferences.maxRows} min={3} max={20}
          onChange={(maxRows) => setPreferences({ maxRows })} />
      </SettingsGroup>
      {/* The muted list is state rather than a preference, so it keeps a card of its own; the
          count is the row and the way back is the text link at its right end. */}
      <SettingsGroup title={t.ignored}>
        <SettingsRow title={t.ignoredCount(ignored)} description={t.ignoredHint} control={
          <SettingsLinkButton disabled={ignored === 0} onClick={clearIgnored}>{t.clearIgnored}</SettingsLinkButton>
        } />
      </SettingsGroup>
    </>
  );
}
