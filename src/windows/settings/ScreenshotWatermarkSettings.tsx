import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { WATERMARK_MODES, WATERMARK_TYPES, type WatermarkMode, type WatermarkType } from "../../features/screenshot/storage";
import { updateScreenshotSettings, useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { primeWatermarkImage } from "../../features/screenshot/watermarkImage";
import { useTranslation } from "../../i18n";

const IMAGE_FILTER = { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] };

export function ScreenshotWatermarkSettings() {
  const t = useTranslation().screenshot.plugin;
  const prefs = useScreenshotSettings();
  const [watermarkText, setWatermarkText] = useState(prefs.watermarkText);
  const [error, setError] = useState("");
  const pickWatermarkImage = () => void (async () => {
    const picked = await openDialog({ multiple: false, filters: [IMAGE_FILTER] });
    if (!picked || Array.isArray(picked)) return;
    setError("");
    try {
      if (await primeWatermarkImage(String(picked))) updateScreenshotSettings({ watermarkImagePath: String(picked) });
      else setError(t.watermarkImageNone);
    } catch (cause) {
      setError(String(cause));
    }
  })();
  return (
    <SettingsGroup title={t.watermark} footer={t.watermarkHint}>
      <SettingsToggleRow title={t.watermarkToggle} checked={prefs.watermarkEnabled}
        onChange={(watermarkEnabled) => updateScreenshotSettings({ watermarkEnabled })} />
      <SettingsRow title={t.watermarkKind} control={
        <SettingsSelect ariaLabel={t.watermarkKind} value={prefs.watermarkType}
          options={WATERMARK_TYPES.map((value) => ({
            value, label: value === "time" ? t.watermarkTime : value === "text" ? t.watermarkTextKind : t.watermarkImageKind,
          }))}
          onChange={(value) => updateScreenshotSettings({ watermarkType: value as WatermarkType })} />
      } />
      {prefs.watermarkType === "text" ? (
        <SettingsRow title={t.watermarkTextLabel} control={
          <SettingsInput value={watermarkText} maxLength={80} aria-label={t.watermarkTextLabel}
            placeholder={t.watermarkTextPlaceholder}
            onChange={(event) => setWatermarkText(event.target.value)}
            onBlur={() => updateScreenshotSettings({ watermarkText: watermarkText })} />
        } />
      ) : null}
      {prefs.watermarkType === "image" ? (
        <SettingsRow title={t.watermarkImageKind} description={prefs.watermarkImagePath ?? t.watermarkImageNone} control={
          <>
            <SettingsLinkButton onClick={pickWatermarkImage}>{t.watermarkImageChoose}</SettingsLinkButton>
            {prefs.watermarkImagePath ? (
              <SettingsLinkButton onClick={() => updateScreenshotSettings({ watermarkImagePath: null })}>{t.watermarkImageReset}</SettingsLinkButton>
            ) : null}
          </>
        } />
      ) : null}
      <SettingsRow title={t.watermarkModeLabel} control={
        <SettingsSelect ariaLabel={t.watermarkModeLabel} value={prefs.watermarkMode}
          options={WATERMARK_MODES.map((value) => ({ value, label: value === "corner" ? t.watermarkCorner : t.watermarkTile }))}
          onChange={(value) => updateScreenshotSettings({ watermarkMode: value as WatermarkMode })} />
      } />
      {error ? <p className="shortcut-control__error" role="alert">{error}</p> : null}
    </SettingsGroup>
  );
}
