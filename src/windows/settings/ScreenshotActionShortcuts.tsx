import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { ShortcutRecordButton } from "../../components/controls/ShortcutRecordButton";
import { ShortcutResetButton } from "../../components/controls/ShortcutResetButton";
import { buildShortcutFromEvent } from "../../features/clipboard/shortcut";
import { CAPTURE_ACTIONS, DEFAULT_CAPTURE_ACTIONS } from "../../features/screenshot/storage";
import { useScreenshotSettings, updateScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { useTranslation } from "../../i18n";

export function ScreenshotActionShortcuts({ onError }: { onError: (text: string) => void }) {
  const all = useTranslation(), t = all.screenshot.plugin;
  const config = useScreenshotSettings();
  const names = { undo: all.screenshot.undo, copy: all.screenshot.copyAndClose, save: all.screenshot.save,
    pin: all.screenshot.pin, recognize: all.screenshot.recognize, translate: all.screenshot.translate };
  const save = (action: keyof typeof DEFAULT_CAPTURE_ACTIONS, shortcut: string) => {
    if (["Ctrl+A", "Shift+C", config.shortcut].includes(shortcut) || CAPTURE_ACTIONS.some((key) => key !== action && config.actions[key] === shortcut)) {
      onError(t.actionsConflict); return;
    }
    try {
      if (!updateScreenshotSettings({ actions: { ...config.actions, [action]: shortcut } })) throw new Error(t.saveFailed);
      onError("");
    } catch (error) { onError(String(error)); }
  };
  return <SettingsGroup title={t.actions} footer={t.actionsHint}>
    {CAPTURE_ACTIONS.map((action) => <div className="shortcut-row" key={action}>
      <div className="shortcut-control"><div className="shortcut-control__meta"><span>{names[action]}</span></div>
        <div className="shortcut-control__actions">
          <ShortcutResetButton label={all.settings.shortcuts.reset(DEFAULT_CAPTURE_ACTIONS[action])}
            isDefault={config.actions[action] === DEFAULT_CAPTURE_ACTIONS[action]} onReset={() => save(action, DEFAULT_CAPTURE_ACTIONS[action])} />
          <ShortcutRecordButton shortcut={config.actions[action]} pressKeysLabel={all.translator.pressShortcut} toShortcut={buildShortcutFromEvent}
            onRecord={(shortcut) => save(action, shortcut)} />
        </div>
      </div>
    </div>)}
  </SettingsGroup>;
}
