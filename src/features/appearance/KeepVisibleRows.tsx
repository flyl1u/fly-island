import { useTranslation } from "../../i18n";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import type { IslandSettings } from "./types";

/** Under "Tuck when idle": stay-visible activities and unseen-message reminders. */
export function KeepVisibleRows({ settings, onSettingsChange }: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const text = useTranslation().settings.keepVisible;
  const fields = ["keepVisibleWhileAgentRunning", "keepVisibleWhileLyrics", "keepVisibleWhileUnseenMessages",
    "breatheTuckedLineForUnseen", "keepVisibleWhileTodoRunning"] as const;
  // Message settings also apply outside idle tucking: browser auto-tuck and a manually tucked line.
  return fields.filter((field) => settings.autoTuck || field === "keepVisibleWhileUnseenMessages" || field === "breatheTuckedLineForUnseen")
    .map((field) => <SettingsToggleRow key={field} indent title={text[field]} checked={settings[field]}
      disabled={settings.neverAutoTuck && field !== "breatheTuckedLineForUnseen"}
      onChange={(value) => onSettingsChange({ ...settings, [field]: value })} />);
}
