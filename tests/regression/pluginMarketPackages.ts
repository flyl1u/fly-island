import { act } from "react";
import type { InstalledPlugin, PluginManifest } from "../../src/features/plugins/api";
import { COMING_SOON_MARKET_IDS, MARKET_PACKAGES, PACKAGED_MARKET_PLUGINS } from "../../src/features/plugins/native/catalog";
import type { SettingsPluginMarketText } from "../../src/i18n/sections/settings/plugins";
import eyeCareManifest from "../../plugins/eye-care/fly-island-plugin.json";
import doubaoManifest from "../../plugins/doubao-sessions/fly-island-plugin.json";
import wirelessManifest from "../../plugins/wireless-battery/fly-island-plugin.json";

export const marketPluginFixtures: Record<string, InstalledPlugin> = Object.fromEntries(
  [eyeCareManifest, doubaoManifest, wirelessManifest].map((source) => [source.id, {
    manifest: { ...source, settings: source.settings.map((setting) => ({ ...setting, options: setting.options ?? [] })) } as PluginManifest,
    enabled: true, directory: `D:\\plugins\\${source.id}`, development: false, settings: {},
  }]),
);

export async function checkPackagedMarketAvailability({ cards, market, installed, installCalls, check, wait }: {
  cards: HTMLElement[];
  market: SettingsPluginMarketText;
  installed: Record<string, InstalledPlugin>;
  installCalls: () => number;
  check: (condition: unknown, label: string) => void;
  wait: () => Promise<void>;
}) {
  for (const { id } of PACKAGED_MARKET_PLUGINS) {
    const name = market.items[id].name;
    const card = cards.find((item) => item.querySelector("h3")?.textContent === name)!;
    const action = card.querySelector<HTMLButtonElement>(".plugin-card__action")!;
    if (id === "doubao-sessions" || id === "wireless-battery") {
      // Both approved packages must be directly installable, not just listed in the market.
      check(!action.disabled && action.textContent === market.install, `${name} 开放安装`);
      const before = installCalls();
      await act(async () => action.click()); await wait();
      const toggle = card.querySelector<HTMLInputElement>("[role='switch']");
      check(installCalls() === before + 1 && installed[id]?.enabled && toggle?.checked
        && card.classList.contains("plugin-card--installed") && !card.querySelector("[role='alert']"), `${name} 点安装时请求对应包并启用`);
      await act(async () => card.querySelector<HTMLButtonElement>(".plugin-card__action")!.click()); await wait();
      check(!installed[id] && !card.classList.contains("plugin-card--installed"), `${name} 装好后仍能卸载`);
    } else if (COMING_SOON_MARKET_IDS.includes(id) || !MARKET_PACKAGES.some((entry) => entry.id === id)) {
      const label = COMING_SOON_MARKET_IDS.includes(id) ? market.comingSoon : market.inDevelopment;
      const before = installCalls();
      check(action.disabled && action.textContent === label, `${name} 显示不可点击的预览按钮`);
      await act(async () => action.click());
      check(installCalls() === before, `${name} 不会触发安装请求`);
    } else {
      check(!action.disabled && action.textContent === market.install, `${name} 保留正常安装入口`);
    }
  }
}
