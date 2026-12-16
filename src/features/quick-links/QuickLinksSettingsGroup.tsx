import { useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { useTranslation } from "../../i18n";
import { QuickLinkRow } from "./QuickLinkRow.tsx";
import { QuickLinkTabs } from "./QuickLinkTabs.tsx";
import {
  QUICK_LINK_TAB_NAME_MAX, makeQuickLink, quickLinkTabDisplayName, quickLinksInTab,
} from "./quickLinks.ts";
import { hostnameOf } from "./logoLookup.ts";
import {
  CUSTOM_SEARCH_ENGINES_MAX, CUSTOM_SEARCH_ENGINE_NAME_MAX, CUSTOM_SEARCH_ENGINE_TEMPLATE_MAX,
  SEARCH_ENGINE_IDS,
} from "./searchEngines.ts";
import { packedSiteIcon } from "./siteIconAssets.ts";
import { siteIcons } from "./siteIcons.ts";
import {
  addCustomSearchEngine, addQuickLink, addQuickLinkTab, removeCustomSearchEngine, removeQuickLinkTab,
  renameQuickLinkTab, setQuickLinkActiveTab, setQuickLinksSearchEngine, updateQuickLink,
  useCustomSearchEngines, useQuickLinkActiveTab, useQuickLinks, useQuickLinksSearchEngine, useQuickLinkTabs,
} from "./useQuickLinks.ts";
import "./QuickLinkRow.css";

/** The plugin's own settings page: search engine, tabs, add, edit and delete the links on the island. */
export function QuickLinksSettingsGroup() {
  const copy = useTranslation().quickLinks;
  const text = copy.settings;
  const tabText = copy.tabs;
  const { links } = useQuickLinks();
  const tabs = useQuickLinkTabs();
  const activeTabId = useQuickLinkActiveTab();
  const engine = useQuickLinksSearchEngine();
  const customEngines = useCustomSearchEngines();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [engineName, setEngineName] = useState("");
  const [engineTemplate, setEngineTemplate] = useState("");
  const [engineInvalid, setEngineInvalid] = useState(false);
  const [tabDropTargetId, setTabDropTargetId] = useState<string | null>(null);
  const enginesFull = customEngines.length >= CUSTOM_SEARCH_ENGINES_MAX;
  const engineOptions = [
    ...SEARCH_ENGINE_IDS.map((id) => ({ id, name: text.engineNames[id] })),
    ...customEngines.map((item) => ({ id: item.id, name: item.name })),
  ];
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.id === activeTabId));
  const activeTab = tabs[activeIndex] ?? tabs[0];
  const visibleLinks = quickLinksInTab(links, tabs, activeTab.id);

  const add = () => {
    const link = makeQuickLink(name, url);
    setInvalid(link === null);
    if (!link) return;
    const routed = { ...link, tab: activeTab.id };
    if (addQuickLink(routed)) {
      // Read the site's own high-resolution icon in the background; the tile falls back until it lands.
      void siteIcons(link.url).then((icons) => {
        const found = icons[0];
        // A bundled mark is resolved from the pack on every paint, so the link must not store the
        // build's hashed asset path — that address dies with the next release.
        if (!found || found.url === packedSiteIcon(hostnameOf(link.url))) return;
        updateQuickLink({ ...routed, icon: { source: "site", value: found.url } });
      });
    }
    setName("");
    setUrl("");
  };

  const chooseEngine = (value: string) => { setQuickLinksSearchEngine(value); };
  const addEngine = () => {
    if (enginesFull) return;
    const created = addCustomSearchEngine(engineName, engineTemplate);
    setEngineInvalid(created === null);
    if (!created) return;
    setEngineName("");
    setEngineTemplate("");
  };
  const fallbackLabel = quickLinkTabDisplayName({ name: "" }, activeIndex, tabText);
  const canDeleteTab = tabs.length > 1 && activeTab.id !== tabs[0].id;

  return (
    <SettingsGroup footer={text.linksHint}>
      <SettingsRow title={text.searchEngine} description={text.searchEngineHint}>
        <div className="quick-links-settings__engine-options">
          {engineOptions.map((option) => (
            <button key={option.id} type="button"
              className={`quick-links-settings__engine-option${engine === option.id ? " quick-links-settings__engine-option--active" : ""}`}
              aria-pressed={engine === option.id} onClick={() => chooseEngine(option.id)}>
              <span>{option.name}</span>
            </button>
          ))}
        </div>
      </SettingsRow>
      <SettingsRow title={text.customEngines}
        description={engineInvalid ? text.customEngineInvalid : enginesFull ? text.customEngineFull : text.customEnginesHint}>
        <div className="quick-links-custom-engines">
          <div className="quick-links-add">
            <div className="quick-links-add__fields">
              <SettingsInput aria-label={text.customEngineName} value={engineName}
                maxLength={CUSTOM_SEARCH_ENGINE_NAME_MAX} placeholder={text.customEngineNamePlaceholder}
                onChange={(event) => { setEngineName(event.target.value); if (engineInvalid) setEngineInvalid(false); }} />
              <SettingsInput aria-label={text.customEngineTemplate} value={engineTemplate}
                maxLength={CUSTOM_SEARCH_ENGINE_TEMPLATE_MAX} placeholder={text.customEngineTemplatePlaceholder}
                onChange={(event) => { setEngineTemplate(event.target.value); if (engineInvalid) setEngineInvalid(false); }}
                onKeyDown={(event) => { if (event.key === "Enter") addEngine(); }} />
            </div>
            <button type="button" className="quick-links-add__button" disabled={enginesFull} onClick={addEngine}>
              {text.customEngineAdd}
            </button>
          </div>
          {customEngines.length > 0 && (
            <ul className="quick-links-custom-engines__list">
              {customEngines.map((item) => (
                <li key={item.id} className="quick-links-custom-engines__item">
                  <span className="quick-links-custom-engines__name">{item.name}</span>
                  <span className="quick-links-custom-engines__template" title={item.template}>{item.template}</span>
                  <SettingsLinkButton tone="danger" ariaLabel={text.customEngineRemoveNamed(item.name)}
                    onClick={() => removeCustomSearchEngine(item.id)}>{text.customEngineRemove}</SettingsLinkButton>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsRow>
      <SettingsRow title={tabText.label} description={tabText.settingsHint}>
        <div className="quick-links-settings__tabs">
          <QuickLinkTabs tabs={tabs} activeTabId={activeTab.id} onSelect={setQuickLinkActiveTab}
            onAdd={() => { addQuickLinkTab(); }} onRename={renameQuickLinkTab}
            dropTargetId={tabDropTargetId} />
        </div>
      </SettingsRow>
      <SettingsRow title={tabText.name} description={canDeleteTab ? tabText.removeHint : undefined}
        control={canDeleteTab ? (
          <SettingsLinkButton tone="danger" ariaLabel={tabText.remove}
            onClick={() => removeQuickLinkTab(activeTab.id)}>{tabText.remove}</SettingsLinkButton>
        ) : undefined}>
        <SettingsInput aria-label={tabText.name} value={activeTab.name} maxLength={QUICK_LINK_TAB_NAME_MAX}
          placeholder={fallbackLabel}
          onChange={(event) => renameQuickLinkTab(activeTab.id, event.target.value)} />
      </SettingsRow>
      {visibleLinks.map((link, index) => (
        <QuickLinkRow key={link.id} link={link} index={index} onTabTargetChange={setTabDropTargetId} />
      ))}
      {visibleLinks.length === 0 && <p className="quick-links-settings__empty">{text.empty}</p>}
      <SettingsRow title={text.add} description={invalid ? text.invalidUrl : text.addHint}>
        <div className="quick-links-add">
          <div className="quick-links-add__fields">
            <SettingsInput aria-label={text.name} value={name} maxLength={40}
              onChange={(event) => setName(event.target.value)} placeholder={text.name} />
            <SettingsInput aria-label={text.url} value={url} maxLength={2048}
              onChange={(event) => setUrl(event.target.value)} placeholder={text.urlPlaceholder}
              onKeyDown={(event) => { if (event.key === "Enter") add(); }} />
          </div>
          <button type="button" className="quick-links-add__button" onClick={add}>{text.add}</button>
        </div>
      </SettingsRow>
    </SettingsGroup>
  );
}
