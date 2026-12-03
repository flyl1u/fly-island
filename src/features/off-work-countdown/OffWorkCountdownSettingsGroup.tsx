import { useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsNumberRow } from "../../components/settings/SettingsNumberRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsSliderRow } from "../../components/settings/SettingsSliderRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import { setWorkCountdownSettings, useWorkCountdown } from "./useWorkCountdown.ts";
import { fetchHolidayJson } from "./api.ts";
import { parseHolidayResponses } from "./holidayUpdate.ts";
import { loadHolidayOverrides, saveHolidayOverrides } from "../todos/calendar-marks/holidayOverrides.ts";
import type { PaydayAdjust } from "./storage.ts";
import type { WorkdayMode } from "./types.ts";
import "./OffWorkCountdownSettingsGroup.css";

function dates(value: string): string[] {
  return [...new Set(value.split(/[\s,;]+/).filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item)))];
}

/** The settings page for the built-in off-work countdown plugin. */
export function OffWorkCountdownSettingsGroup({ onPreview }: { onPreview: (mode: "collapsed" | "offWorkCountdownPanel") => void }) {
  const t = useTranslation().offWorkCountdown.settings;
  const { settings } = useWorkCountdown();
  const modeOptions = [
    { value: "double", label: t.modeDouble },
    { value: "single", label: t.modeSingle },
    { value: "alternate", label: t.modeAlternate },
  ] as const satisfies readonly { value: WorkdayMode; label: string }[];
  const paydayOptions = [
    { value: "none", label: t.paydayAdjustNone },
    { value: "previous", label: t.paydayAdjustPrevious },
    { value: "next", label: t.paydayAdjustNext },
  ] as const satisfies readonly { value: PaydayAdjust; label: string }[];
  const [updating, setUpdating] = useState(false);
  const [updateMessage, setUpdateMessage] = useState("");

  const updateHolidays = async () => {
    setUpdating(true);
    setUpdateMessage("");
    try {
      const year = new Date().getFullYear();
      const responses = await fetchHolidayJson([year, year + 1]);
      const parsed = parseHolidayResponses(responses);
      const years = Object.keys(parsed).map(Number).sort((a, b) => a - b);
      if (years.length === 0) throw new Error("no valid data received");
      if (!saveHolidayOverrides({ ...loadHolidayOverrides(), ...parsed })) throw new Error("could not save");
      setUpdateMessage(t.updateSuccess(years));
    } catch (error) {
      setUpdateMessage(t.updateFailed(String(error)));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <>
      <SettingsGroup title={t.title}>
        <SettingsToggleRow title={t.showCountdown} checked={settings.showCountdown}
          onChange={(showCountdown) => { setWorkCountdownSettings({ showCountdown }); onPreview("collapsed"); }} />
        <SettingsRow title={t.workStart} control={
          <SettingsInput type="time" aria-label={t.workStart} value={settings.workStart}
            onChange={(event) => { setWorkCountdownSettings({ workStart: event.target.value }); }} />
        } />
        <SettingsRow title={t.workEnd} control={
          <SettingsInput type="time" aria-label={t.workEnd} value={settings.workEnd}
            onChange={(event) => { setWorkCountdownSettings({ workEnd: event.target.value }); }} />
        } />
        <SettingsToggleRow title={t.lunchEnabled} checked={settings.lunchEnabled}
          onChange={(lunchEnabled) => { setWorkCountdownSettings({ lunchEnabled }); }} />
        {settings.lunchEnabled && (
          <SettingsRow title={t.lunchStart} control={
            <SettingsInput type="time" aria-label={t.lunchStart} value={settings.lunchStart}
              onChange={(event) => { setWorkCountdownSettings({ lunchStart: event.target.value }); }} />
          } />
        )}
        <SettingsRow title={t.mode} control={
          <SettingsSelect value={settings.workdayMode} options={modeOptions} ariaLabel={t.mode}
            onChange={(workdayMode) => { setWorkCountdownSettings({ workdayMode }); }} />
        } />
        {settings.workdayMode === "alternate" && (
          <SettingsRow title={t.anchor} description={t.anchorHint} control={
            <SettingsInput type="date" aria-label={t.anchor} value={settings.bigWeekAnchor}
              onChange={(event) => { setWorkCountdownSettings({ bigWeekAnchor: event.target.value }); }} />
          } />
        )}
      </SettingsGroup>

      <SettingsGroup title={t.payday}>
        <SettingsNumberRow title={t.payday} value={settings.payday} min={1} max={31}
          onChange={(payday) => { setWorkCountdownSettings({ payday }); }} />
        <SettingsRow title={t.paydayAdjust} control={
          <SettingsSelect value={settings.paydayAdjust} options={paydayOptions} ariaLabel={t.paydayAdjust}
            onChange={(paydayAdjust) => { setWorkCountdownSettings({ paydayAdjust }); }} />
        } />
      </SettingsGroup>

      <SettingsGroup title={t.salary}>
        <SettingsToggleRow title={t.salary} description={t.salaryHint} checked={settings.salaryEnabled}
          onChange={(salaryEnabled) => { setWorkCountdownSettings({ salaryEnabled }); }} />
        {settings.salaryEnabled && (
          <>
            <SettingsNumberRow title={t.salaryAmount} value={settings.monthlySalary} min={0} max={10000000} step={100}
              onChange={(monthlySalary) => { setWorkCountdownSettings({ monthlySalary }); }} />
            <SettingsSliderRow title={t.earnedFontSize} value={settings.earnedFontSize}
              min={11.5} max={22} step={0.5}
              format={(value) => `${value}px`}
              defaultValue={11.5} resetLabel={t.fontSizeReset} indent
              onChange={(earnedFontSize) => { setWorkCountdownSettings({ earnedFontSize }); onPreview("offWorkCountdownPanel"); }} />
          </>
        )}
      </SettingsGroup>

      <SettingsGroup title={t.holiday} footer={t.builtIn}>
        <SettingsRow title={t.updateHolidays} description={t.updateHolidaysHint} control={
          <SettingsLinkButton disabled={updating} onClick={() => { void updateHolidays(); }}>
            {updating ? t.updating : t.updateHolidays}
          </SettingsLinkButton>
        }>
          {updateMessage && <p className="off-work-countdown-settings__status" role="status">{updateMessage}</p>}
        </SettingsRow>
        <SettingsToggleRow title={t.holiday} description={t.holidayHint} checked={settings.holidayEnabled}
          onChange={(holidayEnabled) => { setWorkCountdownSettings({ holidayEnabled }); }} />
        <SettingsRow title={t.customHolidays} description={t.customHint}>
          <textarea className="settings-input off-work-countdown-settings__dates" aria-label={t.customHolidays}
            rows={3} spellCheck={false} defaultValue={settings.customHolidays.join("\n")}
            onBlur={(event) => { setWorkCountdownSettings({ customHolidays: dates(event.target.value) }); }} />
        </SettingsRow>
        <SettingsRow title={t.customWorkdays} description={t.customHint}>
          <textarea className="settings-input off-work-countdown-settings__dates" aria-label={t.customWorkdays}
            rows={3} spellCheck={false} defaultValue={settings.customWorkdays.join("\n")}
            onBlur={(event) => { setWorkCountdownSettings({ customWorkdays: dates(event.target.value) }); }} />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
