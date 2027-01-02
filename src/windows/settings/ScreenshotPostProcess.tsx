import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { editImages } from "../../features/screenshot/api";
import { useTranslation } from "../../i18n";

const IMAGE_FILTER = { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] };
const ROTATIONS = [0, 90, 180, 270] as const;

export function ScreenshotPostProcess() {
  const t = useTranslation().screenshot.plugin;
  const [direction, setDirection] = useState<"vertical" | "horizontal">("vertical");
  const [gap, setGap] = useState("0");
  const [border, setBorder] = useState("0");
  const [rotate, setRotate] = useState("0");
  const [mirror, setMirror] = useState(false);
  const [angle, setAngle] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const number = (value: string) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const chooseImages = () => void (async () => {
    if (busy) return;
    const picked = await openDialog({ multiple: true, filters: [IMAGE_FILTER] });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked.map(String) : [String(picked)];
    if (!paths.length) return;
    setBusy(true);
    setError("");
    try {
      const rotation = ROTATIONS.includes(Number(rotate) as (typeof ROTATIONS)[number]) ? Number(rotate) : 0;
      await editImages({
        paths, direction,
        gap: Math.round(Math.min(200, Math.max(0, number(gap)))),
        border: Math.round(Math.min(200, Math.max(0, number(border)))),
        rotate: rotation, mirror,
        angle: Math.min(45, Math.max(-45, number(angle))),
      });
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  })();
  return (
    <SettingsGroup title={t.postProcess} footer={t.postProcessHint}>
      <SettingsRow title={t.stitchDirection} control={
        <SettingsSelect ariaLabel={t.stitchDirection} value={direction}
          options={[{ value: "vertical", label: t.stitchVertical }, { value: "horizontal", label: t.stitchHorizontal }]}
          onChange={(value) => setDirection(value as "vertical" | "horizontal")} />
      } />
      <SettingsRow title={t.stitchGap} control={
        <SettingsInput value={gap} aria-label={t.stitchGap} onChange={(event) => setGap(event.target.value)} />
      } />
      <SettingsRow title={t.stitchBorder} control={
        <SettingsInput value={border} aria-label={t.stitchBorder} onChange={(event) => setBorder(event.target.value)} />
      } />
      <SettingsRow title={t.rotate} control={
        <SettingsSelect ariaLabel={t.rotate} value={rotate}
          options={[
            { value: "0", label: t.rotate0 }, { value: "90", label: t.rotate90 },
            { value: "180", label: t.rotate180 }, { value: "270", label: t.rotate270 },
          ]}
          onChange={setRotate} />
      } />
      <SettingsRow title={t.fineAngle} control={
        <SettingsInput value={angle} aria-label={t.fineAngle} onChange={(event) => setAngle(event.target.value)} />
      } />
      <SettingsToggleRow title={t.mirror} checked={mirror} onChange={setMirror} />
      <SettingsRow title={t.chooseImages} control={
        <SettingsLinkButton disabled={busy} onClick={chooseImages}>{t.chooseImages}</SettingsLinkButton>
      } />
      {error ? <p className="shortcut-control__error" role="alert">{error}</p> : null}
    </SettingsGroup>
  );
}
