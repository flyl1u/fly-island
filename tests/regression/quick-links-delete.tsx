import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import { QuickLinksSettingsGroup } from "../../src/features/quick-links/QuickLinksSettingsGroup";
import {
  QUICK_LINKS_ACTIVE_TAB_KEY, QUICK_LINKS_CUSTOM_ENGINES_KEY, QUICK_LINKS_KEY,
  QUICK_LINKS_ORDER_UNLOCKED_KEY, QUICK_LINKS_SEARCH_ENGINE_KEY, QUICK_LINKS_TABS_KEY,
} from "../../src/features/quick-links/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([
  { id: "a", name: "甲", url: "https://a.example/", icon: { source: "letter" }, color: "#5fa8e8" },
  { id: "b", name: "乙", url: "https://b.example/", icon: { source: "letter" }, color: "#54b56b" },
]));
localStorage.removeItem(QUICK_LINKS_TABS_KEY);
localStorage.removeItem(QUICK_LINKS_ACTIVE_TAB_KEY);
localStorage.removeItem(QUICK_LINKS_ORDER_UNLOCKED_KEY);
localStorage.removeItem(QUICK_LINKS_CUSTOM_ENGINES_KEY);
localStorage.removeItem(QUICK_LINKS_SEARCH_ENGINE_KEY);

const opened: string[] = [];
mockIPC((command, payload) => {
  if (command === "plugin:opener|open_url") {
    opened.push(String((payload as { url?: unknown }).url ?? ""));
    return null;
  }
  return null;
});

const messages: string[] = [];
const check = (ok: boolean, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
const fixture = document.getElementById("fixture")!;
const root = createRoot(fixture);

function Page() {
  return (
    <StrictMode>
      <I18nProvider>
        <div className="quick-links-settings-test"><QuickLinksSettingsGroup /></div>
        <div className="quick-links-island-test"><QuickLinksIslandPanel /></div>
      </I18nProvider>
    </StrictMode>
  );
}

const savedIds = () => (JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as { id: string }[]).map((item) => item.id);
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const tile = (id: string) => island().querySelector<HTMLElement>(`[data-quick-link-id="${id}"]`)!;
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

async function run() {
  await act(async () => root.render(<Page />));
  check(savedIds().join() === "a,b", "初始两个快捷网址");
  const icon = tile("a").querySelector<HTMLElement>(".quick-links-tile__icon")!;
  await act(async () => {
    icon.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const deleteButton = tile("a").querySelector<HTMLButtonElement>(".quick-links-tile__action--delete")!;
  check(Boolean(deleteButton), "右键图标可显示删除按钮");
  await click(deleteButton);
  const deletingTile = document.querySelector<HTMLElement>(".quick-links-tile--deleting");
  const burst = deletingTile?.querySelector<HTMLElement>(".quick-links-tile__burst");
  const particles = [...(burst?.querySelectorAll<HTMLElement>(".quick-links-tile__particle") ?? [])];
  check(deletingTile?.classList.contains("quick-links-tile--overlay") === true
    && burst !== null && particles.length === 48,
  "点击删除后生成 48 个粒子的裂开动画浮层");
  check(particles.every((particle) => getComputedStyle(particle).animationName === "quick-links-particle-fly")
    && particles.some((particle) => particle.style.getPropertyValue("--dx") !== "")
    && new Set(particles.map((particle) => `${particle.style.getPropertyValue("--dx")},${particle.style.getPropertyValue("--dy")}`)).size > 12,
  "粒子带随机方向的飞散动画");
  check(savedIds().join() === "b" && opened.length === 0
    && island().querySelector('[data-quick-link-id="a"]') === null
    && document.querySelectorAll("[data-quick-link-row]").length === 1,
  "删除在点击时立即写入存储并同步设置页，动画期间不再停留在可恢复状态");
  const dissolvingIcon = deletingTile?.querySelector<HTMLElement>(".quick-links-tile__icon > .quick-link-icon");
  check(deletingTile?.querySelector(".quick-links-tile__name") !== null
    && dissolvingIcon != null
    && getComputedStyle(dissolvingIcon).animationName === "quick-links-icon-dissolve",
  "浮层中的原图标与名称播放消散动画");

  await wait(700);
  check(savedIds().join() === "b"
    && document.querySelector(".quick-links-tile__burst") === null
    && document.querySelector(".quick-links-tile--deleting") === null,
  "动画结束后移除浮层");
  check(document.querySelectorAll("[data-quick-link-row]").length === 1
    && document.querySelector<HTMLElement>("[data-quick-link-row]")?.dataset.quickLinkRow === "b",
  "设置页同步移除被删除的网址");

  // Deleting the remaining tile leaves the one-row-tall empty state immediately; unmounting
  // during the burst must not resurrect it.
  const iconB = tile("b").querySelector<HTMLElement>(".quick-links-tile__icon")!;
  await act(async () => {
    iconB.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await click(tile("b").querySelector<HTMLButtonElement>(".quick-links-tile__action--delete")!);
  const empty = island().querySelector<HTMLElement>(".quick-links-island__empty");
  check(savedIds().length === 0 && empty !== null && Math.abs(empty.getBoundingClientRect().height - 66) < 1
    && document.querySelector(".quick-links-tile--deleting") !== null,
  "删空当前标签页后立即进入一行高度的空状态，碎裂浮层仍在播放");
  await act(async () => { root.unmount(); });
  await wait(700);
  check(savedIds().length === 0 && document.querySelector(".quick-links-tile--deleting") === null,
  "碎裂动画期间卸载编辑容器不会撤销已提交的删除");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
