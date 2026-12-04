import { useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import { CollapsedDimensionRows } from "../../features/appearance/CollapsedDimensionRows";
import { CollapsedIslandSection } from "../../features/appearance/CollapsedIslandSection";
import { CollapsedLayoutEditor } from "../../features/appearance/CollapsedLayoutEditor";
import { ColorSettingsSection } from "../../features/appearance/ColorSettingsSection";
import { AppearancePresetSection } from "../../features/appearance/AppearancePresetSection";
import { IslandCornerRows } from "../../features/appearance/IslandCornerRows";
import { IslandPreview } from "../../features/appearance/IslandPreview";
import {
  CollapsedScaleRow, ExpandedScaleRow, FontRows, MaterialRows, OpacityRow, PageButtonsRow, SchemeRow,
} from "../../features/appearance/StyleRows";
import { TopEdgeShoulderRows } from "../../features/appearance/TopEdgeShoulderRows";
import { TuckLookRows } from "../../features/appearance/TuckLookRows";
import type { IslandSettings } from "../../features/appearance/types";
import { appearancePreviewMode } from "./appearancePreview";
import { saveLegacySettingsUi, useLegacySettingsUi } from "./legacyUi";
import type { PanelPreviewMode, RequestPanelPreview } from "./panelPreview";

/**
 * Settings → Appearance (docs/design/settings.md, 2026-11-19): one kind of setting per group, so
 * each is found in one place: a preview; the theme; colours; the font; every size; every corner;
 * what sits where on the collapsed island and what it shows first; the tucked look; and last the
 * whole-look presets.
 */
export function AppearanceSettingsPage({
  settings,
  onSettingsChange,
  onPreview,
  standalone,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  onPreview: RequestPanelPreview;
  standalone: boolean;
}) {
  const t = useTranslation();
  const text = t.settings.appearance;
  const legacyText = text.legacyUi ?? {
    title: "Settings look",
    label: "Legacy settings interface",
    hint: "Hide the coloured category icons in the sidebar and go back to the text-only list of 3.4.4 and earlier.",
  };
  const legacyUi = useLegacySettingsUi();
  const [expandedScalePreview, setExpandedScalePreview] = useState<number | null>(null);
  const [fontSizePreview, setFontSizePreview] = useState<number | null>(null);
  const updateAppearance = (next: IslandSettings, mode = appearancePreviewMode(settings, next), width?: number) => {
    onSettingsChange(next);
    if (mode) onPreview(mode, width);
  };
  const rows = { settings, onSettingsChange: (next: IslandSettings) => updateAppearance(next) };
  const previewBound = (bound: "min" | "max"): PanelPreviewMode => bound === "min" ? "collapsedMin" : "collapsedMax";
  return (
    <>
      <IslandPreview settings={{
        ...settings,
        expandedScale: expandedScalePreview ?? settings.expandedScale,
        islandFontPercent: fontSizePreview ?? settings.islandFontPercent,
      }} />
      <SettingsGroup title={text.themeTitle}>
        <SchemeRow {...rows} />
        <MaterialRows {...rows} />
        <OpacityRow {...rows} />
      </SettingsGroup>
      <ColorSettingsSection {...rows} />
      <SettingsGroup title={text.textSizeTitle}>
        <FontRows {...rows} live={standalone} onFontSizePreview={setFontSizePreview} />
      </SettingsGroup>
      <SettingsGroup title={text.sizeTitle} footer={text.collapsedDimensions.hint}>
        <CollapsedScaleRow {...rows} />
        <ExpandedScaleRow {...rows} live={standalone} onExpandedScalePreview={setExpandedScalePreview} />
        <CollapsedDimensionRows settings={settings}
          onChange={(next, bound) => bound
            ? updateAppearance(next, previewBound(bound), bound === "min" ? next.collapsedAutoWidthMin : next.collapsedAutoWidthMax)
            : updateAppearance(next)}
          onBoundPreview={standalone ? (bound, width) => onPreview(previewBound(bound), width) : undefined} />
      </SettingsGroup>
      <SettingsGroup title={text.cornersTitle}>
        <IslandCornerRows settings={settings} onChange={rows.onSettingsChange} />
        {settings.islandShape !== "capsule" && <TopEdgeShoulderRows settings={settings} onChange={rows.onSettingsChange} />}
      </SettingsGroup>
      <CollapsedLayoutEditor {...rows}>
        <PageButtonsRow {...rows} />
      </CollapsedLayoutEditor>
      <CollapsedIslandSection {...rows} />
      <SettingsGroup title={t.settings.expand.tuckTitle}>
        <TuckLookRows settings={settings} onSettingsChange={(next) => updateAppearance(next, "tucked")} live={standalone} />
      </SettingsGroup>
      <AppearancePresetSection {...rows} />
      <SettingsGroup title={legacyText.title}>
        <SettingsToggleRow
          title={legacyText.label}
          description={legacyText.hint}
          checked={legacyUi}
          onChange={saveLegacySettingsUi}
        />
      </SettingsGroup>
    </>
  );
}
