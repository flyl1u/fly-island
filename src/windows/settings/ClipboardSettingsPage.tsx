import { ClipboardSettingsSection } from "../../features/clipboard/ClipboardSettingsSection";
import { useClipboardSettings } from "../../features/clipboard/useClipboardSettings";
import type { IslandSettings } from "../../features/appearance/types";
import { useTranslation } from "../../i18n";
import { ModuleSwitchSection } from "./ModuleSwitchSection";
import { ClipboardStorageRows } from "../../features/clipboard/ClipboardStorageRows";
import { ShelfSettingsGroup } from "./ShelfSettingsGroup";

/** Settings → Clipboard & files: clipboard history (switch, images, length), then the file shelf. The shortcut lives on the General page. */
export function ClipboardSettingsPage({
  settings,
  onSettingsChange,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation();
  const [clipboardSettings, updateClipboardSettings] = useClipboardSettings();

  return (
    <>
      <ModuleSwitchSection
        label={t.settings.modules.clipboard}
        checked={clipboardSettings.enabled}
        onChange={(enabled) => updateClipboardSettings({ ...clipboardSettings, enabled })}
      />
      {clipboardSettings.enabled && (
        <ClipboardSettingsSection
          clipboardSettings={clipboardSettings}
          onClipboardSettingsChange={updateClipboardSettings}
          visibleRows={settings.clipboardVisibleRows}
          onVisibleRowsChange={(clipboardVisibleRows) => onSettingsChange({ ...settings, clipboardVisibleRows })}
          hoverPreview={settings.clipboardHoverPreview}
          onHoverPreviewChange={(clipboardHoverPreview) => onSettingsChange({ ...settings, clipboardHoverPreview })}
          detached={settings.clipboardDetached}
          onDetachedChange={(clipboardDetached) => onSettingsChange({ ...settings, clipboardDetached })}
          closeOnBlur={settings.clipboardCloseOnBlur}
          onCloseOnBlurChange={(clipboardCloseOnBlur) => onSettingsChange({ ...settings, clipboardCloseOnBlur })}
        />
      )}
      {clipboardSettings.enabled && <ClipboardStorageRows />}
      <ShelfSettingsGroup settings={settings} onSettingsChange={onSettingsChange} />
    </>
  );
}
