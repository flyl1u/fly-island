import { useCallback, useEffect, useMemo, useState } from "react";
import type { SelectOption } from "../../components/controls/SelectControl";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import {
  getGithubMirrorSites,
  getUpdaterProxy,
  probeGithubMirrors,
  setGithubMirrorPolicy,
  type MirrorProbe,
} from "./api";
import { loadGithubMirrorPolicy, saveGithubMirrorPolicy, type GithubMirrorPolicy } from "./storage";
import "./GithubMirrorSettingsSection.css";

const AUTOMATIC = "__automatic__";

/** 只为简体中文和英文写了这一节；其他界面语言先用英文文案。 */
const FALLBACK = {
  title: "GitHub acceleration",
  enabled: "Accelerate GitHub downloads",
  enabledHint: "Updates, plugins and models also try these reverse-proxy sites and keep whichever is fastest. When none answers, GitHub is used directly.",
  site: "Proxy site",
  siteHint: "Automatic measures them first and then races them; picking one uses only that site.",
  auto: "Automatic (measured)",
  probe: "Measure",
  probing: "Measuring…",
  unavailable: "unavailable",
};

function latencyLabel(ms: number, unavailable: string) {
  if (ms < 0) return unavailable;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

/**
 * Settings → About → GitHub acceleration: the switch, the site picker and the measured
 * latency of every site. The backend races the sites on every download, so the numbers here
 * are a preview, not the routing decision.
 */
export function GithubMirrorSettingsSection() {
  const text = useTranslation().settings.project.githubMirror ?? FALLBACK;
  const [policy, setPolicy] = useState<GithubMirrorPolicy>(loadGithubMirrorPolicy);
  const [sites, setSites] = useState<string[]>([]);
  const [probes, setProbes] = useState<MirrorProbe[]>([]);
  const [probing, setProbing] = useState(false);

  const measure = useCallback(async () => {
    setProbing(true);
    try {
      const proxy = await getUpdaterProxy().catch(() => null);
      setProbes(await probeGithubMirrors(proxy));
    } catch (error) {
      console.error("Failed to measure the GitHub mirrors", error);
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    void setGithubMirrorPolicy(policy.enabled, policy.site).catch((error) =>
      console.error("Failed to apply the GitHub mirror policy", error));
  }, [policy]);

  useEffect(() => {
    void getGithubMirrorSites()
      .then(setSites)
      .catch((error) => console.error("Failed to load the GitHub mirror sites", error));
  }, []);

  useEffect(() => {
    void measure();
  }, [measure]);

  const options = useMemo<SelectOption<string>[]>(() => {
    const latency = new Map(probes.map((probe) => [probe.site, probe.ms]));
    const rank = (site: string) => {
      const ms = latency.get(site);
      return ms === undefined || ms < 0 ? Number.MAX_SAFE_INTEGER : ms;
    };
    const ordered = [...sites].sort((a, b) => rank(a) - rank(b));
    return [
      { value: AUTOMATIC, label: text.auto },
      ...ordered.map((site) => {
        const shown = site.replace(/^https?:\/\//, "");
        const ms = latency.get(site);
        return { value: site, label: ms === undefined ? shown : `${shown} · ${latencyLabel(ms, text.unavailable)}` };
      }),
    ];
  }, [sites, probes, text.auto, text.unavailable]);

  const update = (patch: Partial<GithubMirrorPolicy>) => {
    setPolicy((current) => {
      const next = { ...current, ...patch };
      saveGithubMirrorPolicy(next);
      return next;
    });
  };

  return (
    <SettingsGroup title={text.title}>
      <SettingsToggleRow
        title={text.enabled}
        description={text.enabledHint}
        checked={policy.enabled}
        onChange={(enabled) => update({ enabled })}
      />
      <SettingsRow
        title={text.site}
        description={text.siteHint}
        disabled={!policy.enabled}
        control={
          <div className="github-mirror-picker">
            <SettingsSelect
              value={policy.site ?? AUTOMATIC}
              options={options}
              ariaLabel={text.site}
              disabled={!policy.enabled}
              onChange={(value) => update({ site: value === AUTOMATIC ? null : value })}
            />
            <SettingsLinkButton disabled={!policy.enabled || probing} onClick={() => void measure()}>
              {probing ? text.probing : text.probe}
            </SettingsLinkButton>
          </div>
        }
      />
    </SettingsGroup>
  );
}
