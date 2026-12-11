import { Fragment } from "react";
import { useTranslation } from "../../i18n";
import { SettingsSliderRow } from "../../components/settings/SettingsSliderRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { UNSEEN_BREATHE_SECONDS } from "./settingsLimits";
import type { IslandSettings } from "./types";

/** Under "Tuck when idle": stay-visible activities and unseen-message reminders. */
export function KeepVisibleRows({ settings, onSettingsChange }: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation();
  const text = t.settings.keepVisible;
  const fields = ["keepVisibleWhileAgentRunning", "keepVisibleWhileLyrics", "keepVisibleWhileUnseenMessages",
    "breatheTuckedLineForUnseen", "keepVisibleWhileTodoRunning"] as const;
  // Message settings also apply outside idle tucking: browser auto-tuck and a manually tucked line.
  return fields.filter((field) => settings.autoTuck || field === "keepVisibleWhileUnseenMessages" || field === "breatheTuckedLineForUnseen")
    .map((field) => (
      <Fragment key={field}>
        <SettingsToggleRow indent title={text[field]} checked={settings[field]}
          disabled={settings.neverAutoTuck && field !== "breatheTuckedLineForUnseen"}
          onChange={(value) => onSettingsChange({ ...settings, [field]: value })} />
        {field === "breatheTuckedLineForUnseen" && settings.breatheTuckedLineForUnseen && (
          <SettingsSliderRow indent title={text.unseenBreatheSeconds} value={settings.unseenBreatheSeconds}
            min={UNSEEN_BREATHE_SECONDS.min} max={UNSEEN_BREATHE_SECONDS.max} step={UNSEEN_BREATHE_SECONDS.step}
            format={(value) => `${value} ${t.settings.expand.secondsUnit}`}
            defaultValue={UNSEEN_BREATHE_SECONDS.default} resetLabel={t.settings.layout.resetToDefault}
            onChange={(unseenBreatheSeconds) => onSettingsChange({ ...settings, unseenBreatheSeconds })} />
        )}
      </Fragment>
    ));
}
