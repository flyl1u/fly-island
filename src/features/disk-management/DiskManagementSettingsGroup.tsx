import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsNumberRow } from "../../components/settings/SettingsNumberRow";
import { useTranslation } from "../../i18n";
import { ExternalStorageSettingsGroup } from "../external-storage/ExternalStorageSettingsGroup.tsx";
import { setLocalPreferences } from "../local-disk/index.ts";
import { useLocalDisk } from "../local-disk/useLocalDisk.ts";

/** Settings for the Disk Management plugin: local disks first, then external storage. */
export function DiskManagementSettingsGroup() {
  const t = useTranslation().diskManagement.settings;
  const state = useLocalDisk();

  return (
    <>
      <SettingsGroup title={t.localTitle}>
        <SettingsNumberRow title={t.maxRows} description={t.maxRowsHint}
          value={state.preferences.maxRows} min={3} max={20}
          onChange={(maxRows) => setLocalPreferences({ maxRows })} />
      </SettingsGroup>
      <ExternalStorageSettingsGroup />
    </>
  );
}
