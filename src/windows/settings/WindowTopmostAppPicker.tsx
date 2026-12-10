import { useEffect, useRef, useState } from "react";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { listWindowTopmostApps, type WindowTopmostApp } from "../../features/window-topmost/api";
import { useLocale } from "../../i18n";
import { windowTopmostText } from "../../i18n/sections/settings/windowTopmost";
import "./WindowTopmostAppPicker.css";

export function WindowTopmostAppPicker({ excluded, busy, onChange }: {
  excluded: string[];
  busy: boolean;
  onChange: (excluded: string[]) => void;
}) {
  const { locale } = useLocale();
  const t = windowTopmostText(locale);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [apps, setApps] = useState<WindowTopmostApp[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [revision, setRevision] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const needsApps = open || excluded.length > 0;

  useEffect(() => {
    if (!needsApps) return;
    let current = true;
    setState("loading");
    void listWindowTopmostApps().then((entries) => {
      if (!current) return;
      setApps(entries.sort((a, b) => a.name.localeCompare(b.name, locale)));
      setState("ready");
    }).catch(() => { if (current) setState("error"); });
    return () => { current = false; };
  }, [needsApps, revision, locale]);

  useEffect(() => {
    if (open) search.current?.focus();
  }, [open]);

  const excludedKeys = new Set(excluded.map((app) => app.toLowerCase()));
  const names = new Map(apps.map(({ executable, name }) => [executable, name]));
  const normalizedQuery = query.trim().toLowerCase();
  const candidates = apps.filter(({ name, executable }) => !excludedKeys.has(executable)
    && (name.toLowerCase().includes(normalizedQuery) || executable.includes(normalizedQuery)));

  return <SettingsRow title={t.exclusions} description={t.exclusionHelp}
    control={<SettingsLinkButton disabled={busy} onClick={() => {
      if (!open && needsApps) setRevision((value) => value + 1);
      setOpen(!open);
    }}>{open ? t.closeApps : t.chooseApps}</SettingsLinkButton>}>
    {excluded.length > 0 && <ul className="topmost-app-picker__list" aria-label={t.exclusions}>
      {excluded.map((app) => {
        const name = names.get(app.toLowerCase()) ?? app.replace(/\.exe$/i, "");
        return <li className="topmost-app-picker__row" key={app}>
          <span>{name}</span>
          <SettingsLinkButton disabled={busy} ariaLabel={t.removeNamed(name)}
            onClick={() => onChange(excluded.filter((value) => value !== app))}>{t.removeApp}</SettingsLinkButton>
        </li>;
      })}
    </ul>}
    {open && <div className="topmost-app-picker">
      <div className="topmost-app-picker__search">
        <SettingsInput ref={search} type="search" aria-label={t.searchApps} placeholder={t.searchApps}
          value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        <SettingsLinkButton disabled={state === "loading"} onClick={() => setRevision((value) => value + 1)}>{t.refreshApps}</SettingsLinkButton>
      </div>
      {state === "loading" ? <p role="status">{t.appsLoading}</p>
        : state === "error" ? <p role="alert">{t.appsFailed}</p>
          : candidates.length === 0 ? <p role="status">{t.appsEmpty}</p>
            : <ul className="topmost-app-picker__list topmost-app-picker__choices" aria-label={t.chooseApps}>
              {candidates.map(({ executable, name }) => <li className="topmost-app-picker__row" key={executable}>
                <span>{name}</span>
                <SettingsLinkButton disabled={busy} ariaLabel={t.addNamed(name)}
                  onClick={() => onChange([...excluded, executable])}>{t.addApp}</SettingsLinkButton>
              </li>)}
            </ul>}
    </div>}
  </SettingsRow>;
}
