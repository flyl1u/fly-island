import type { ReactNode } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";

/** A module page's on/off switch: the page's first card, no group title of its own. */
export function ModuleSwitchSection({
  label,
  checked,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}) {
  const t = useTranslation();

  return (
    <SettingsGroup>
      <SettingsToggleRow title={label} description={t.settings.modules.hint} checked={checked} onChange={onChange} />
      {children}
    </SettingsGroup>
  );
}
