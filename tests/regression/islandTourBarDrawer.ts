import { act } from "react";
import { emit } from "@tauri-apps/api/event";
import { loadSettings } from "../../src/features/appearance/storage";
import { PAGE_DOTS } from "../../src/features/appearance/settingsLimits";
import type { IslandSettings, PageDot } from "../../src/features/appearance/types";
import type { InstalledPlugin, PluginsSnapshot } from "../../src/features/plugins/api";
import { setClockWeatherSettings } from "../../src/features/weather";
import { TRANSLATIONS } from "../../src/i18n";
import { barVisibilityMock, prepareBarVisibility } from "./islandTourBarVisibility";
import { TOUR_SHELF } from "./islandTourMocks";

const key = "fly-island-settings";
const plugin = (id: string): InstalledPlugin => ({
  enabled: true, directory: "D:\\Fixture", development: false, settings: {},
  manifest: { id, name: { "zh-CN": id, en: id }, description: { "zh-CN": id, en: id }, version: "1.0.0",
    apiVersion: 1, runtime: { command: "fixture.exe" }, permissions: [], contributes: ["panel"], panel: { icon: "puzzle" }, settings: [], actions: [] },
});
export const barDrawerMock: PluginsSnapshot = {
  registry: { installed: { z: plugin("z"), a: plugin("a") }, developerMode: false, indexUrl: "" },
  live: { z: { status: "ready", sessions: [], quota: [], notifications: [], panel: {
    headline: "Plugin z", note: null, rows: [], actions: [], islandActions: null, attention: true,
  } } },
};
export function prepareBarDrawer() {
  prepareBarVisibility();
  // Pretend the two packaged plugins were installed before drawer support existed.
  const { pageDrawer, barMaxIcons, ...old } = loadSettings();
  localStorage.setItem(key, JSON.stringify({ ...old, pageOrder: PAGE_DOTS, translationShowInBar: true, fileShelfBarMode: "always",
    batteryHideWhenFullInBar: false, weatherShowInBar: true, pageButtonStyle: "icon" }));
}

type Tour = {
  mount: () => void;
  click: (selector: string) => Promise<void>;
  settle: (ms: number) => Promise<void>;
  check: (condition: unknown, message: string) => void;
  results: HTMLElement;
  messages: string[];
};

export async function checkBarDrawerTour({ mount, click, settle, check, results, messages }: Tour) {
  const t = TRANSLATIONS["zh-CN"];
  const list = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].map((el) => el.dataset.reorderId as PageDot);
  const bar = () => list(".editor-dots > [data-reorder-id]");
  const cells = () => list(".island-page-drawer > [data-reorder-id]");
  const drawer = () => document.querySelector<HTMLElement>(".island-page-drawer");
  const button = () => document.querySelector<HTMLButtonElement>(".dot-button--drawer");
  const saved = loadSettings;
  const selected = () => document.querySelector(".island")?.className;
  const patch = (next: Partial<IslandSettings>) => act(async () => {
    localStorage.setItem(key, JSON.stringify({ ...saved(), ...next }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  const openAppearance = async () => {
    await click(".island-settings-button");
    await click(".settings-sidebar__item[data-category='appearance']");
  };
  const stepper = () => document.querySelector<HTMLInputElement>(`input[aria-label="${t.settings.appearance.pageBar.title}"]`)!;
  const setLimit = async (value: number) => {
    const input = stepper();
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.blur());
    await settle(300);
  };
  const item = (zone: "bar" | "drawer", id: PageDot, settings = false) =>
    document.querySelector<HTMLElement>(`${settings ? ".page-bar-order" : ".island__header"} [data-reorder-zone="${zone}"] [data-reorder-id="${id}"]`)!;
  const drag = async (source: HTMLElement, target: HTMLElement, whileOver?: () => void, before = false) => {
    const from = source.getBoundingClientRect(), to = target.getBoundingClientRect();
    const x = from.left + from.width / 2, y = from.top + from.height / 2;
    const tx = to.left + to.width * (before ? 0.25 : 0.5), ty = to.top + to.height * (before ? 0.25 : 0.5);
    const fire = (type: string, clientX: number, clientY: number) => source.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 24, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX, clientY,
    }));
    await act(async () => { fire("pointerdown", x, y); });
    await act(async () => { fire("pointermove", x + 6, y); });
    await act(async () => { fire("pointermove", tx, ty); });
    whileOver?.();
    await act(async () => { fire("pointerup", tx, ty); source.click(); });
    await settle(200);
  };
  const keyDown = (target: Element, pressed: string) => act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true, cancelable: true }));
  });
  try {
    await act(async () => mount());
    await settle(700);
    await click(".island__open-button");
    const old = ["todo", "music", "clipboard", "shelf", "translation", "battery", "forecast", "plugin:a", "plugin:z", "qq"];
    check(bar().join() === old.join() && saved().pageOrder.slice(-1)[0] === "qq" && saved().barMaxIcons === null && !button(),
      "Legacy actual order is unchanged: original dots, sorted plugins, messages; no drawer by default");
    check(!document.querySelector(".island__agent-button[data-reorder-id]"), "Agent remains fixed and outside the limit");
    await openAppearance();
    check(stepper().value === t.settings.appearance.pageBar.unlimited && !document.querySelector(".agent-page-preview__page--drawer"),
      "Appearance stepper and preview start unlimited");
    await setLimit(4);
    check(saved().barMaxIcons === 4 && bar().join() === old.slice(0, 4).join() && saved().pageDrawer.join() === old.slice(4).join(),
      "Setting four permanent icons moves the tail into the front of the drawer");
    check(button() && button()!.previousElementSibling?.getAttribute("data-reorder-id") === "shelf"
      && document.querySelector(".agent-page-preview__page--drawer"), "Drawer sits last before window actions and is drawn in the preview");
    check(button()!.querySelector(".island-update-dot"), "Plugin or message attention in the drawer gives its button the red dot");
    await click(".dot-button--drawer");
    const grid = drawer()!, gridBox = grid.getBoundingClientRect(), islandBox = document.querySelector(".island")!.getBoundingClientRect();
    const nodes = [...grid.querySelectorAll<HTMLElement>("[data-reorder-id]")];
    check(cells().join() === old.slice(4).join() && nodes.every((cell) => cell.offsetWidth === 40 && cell.offsetHeight === 40)
      && nodes[1].offsetLeft - nodes[0].offsetLeft === 48 && nodes[4].offsetTop - nodes[0].offsetTop === 48,
    "Drawer uses four 40px cells across with 8px space");
    check(gridBox.left >= islandBox.left && gridBox.right <= islandBox.right && gridBox.bottom <= islandBox.bottom
      && gridBox.top >= button()!.getBoundingClientRect().bottom, "Popup fits beneath its button inside the native island panel");
    check(document.activeElement === nodes[0], "Keyboard activation focuses the first drawer cell");
    await keyDown(nodes[0], "ArrowRight");
    check(document.activeElement === nodes[1], "ArrowRight focuses the next drawer cell");
    await keyDown(nodes[1], "ArrowDown");
    check(document.activeElement === nodes[5], "ArrowDown moves one drawer row");
    await keyDown(nodes[5], "Escape");
    await settle(250);
    check(!drawer() && document.querySelector(".island--expanded") && document.activeElement === button(), "Escape closes only the drawer and restores focus");
    await click(".dot-button--drawer");
    await click(".island__content");
    check(!drawer(), "Clicking outside the drawer closes it");

    const beforePage = selected();
    await drag(item("bar", "todo"), button()!, () => check(button()!.classList.contains("dot-button--active"), "Drawer button highlights an accepted drag"));
    check(bar().join() === "music,clipboard,shelf" && saved().pageDrawer.slice(-1)[0] === "todo" && selected() === beforePage,
      "Dropping on the drawer button appends the page without navigating");
    await click(".dot-button--drawer");
    await drag(item("drawer", "qq"), item("drawer", "translation"));
    check(cells()[0] === "qq" && saved().pageDrawer[0] === "qq" && drawer(), "Drawer items can reorder in the open grid");
    await drag(item("drawer", "todo"), item("bar", "music"), () => check(drawer()?.dataset.open === "true", "Popup stays open during cross-zone dragging"), true);
    check(bar().join() === "todo,music,clipboard,shelf" && drawer()?.dataset.open === "true", "Dragging out inserts into the requested bar position");
    await drag(item("drawer", "translation"), item("bar", "music"), undefined, true);
    check(bar().join() === "todo,translation,music,clipboard" && saved().pageDrawer[0] === "shelf", "A full bar evicts its last permanent icon to the front");
    await click(".island-page-drawer [data-reorder-id='battery']");
    check(!drawer() && button()?.classList.contains("dot-button--active") && document.querySelector(".battery-panel"), "Selecting a drawer cell opens its page and marks the drawer active");
    await click(".editor-dots [data-reorder-id='clipboard']");
    await act(async () => document.querySelector(".island__header")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 })));
    await settle(700);
    check(document.querySelector(".shelf-panel"), "Wheel steps from the last bar entry to the first drawer entry");

    await openAppearance();
    const previous = saved().pageDrawer.join();
    await setLimit(10);
    check(saved().barMaxIcons === 10 && saved().pageDrawer.join() === previous, "Raising the limit does not take anything out automatically");
    await setLimit(2);
    check(saved().barMaxIcons === null && saved().pageDrawer.join() === previous && button(), "Unlimited keeps a nonempty drawer");
    await drag(item("bar", "music", true), item("drawer", "shelf", true), undefined, true);
    check(saved().pageDrawer[0] === "music" && !bar().includes("music"), "Settings list cross-zone drag updates the real bar");
    for (const id of [...saved().pageDrawer]) {
      const handle = item("drawer", id, true).querySelector("button")!;
      await keyDown(handle, "ArrowLeft");
      await settle(100);
    }
    check(!saved().pageDrawer.length && !button(), "Emptying the drawer while unlimited removes its button");
    await patch({ barMaxIcons: 3, translationShowInBar: false, weatherShowInBar: false, batteryHideWhenFullInBar: true,
      fileShelfBarMode: "whenFiles", collapsedHidden: ["weather"] });
    await act(async () => {
      barVisibilityMock.shelf = TOUR_SHELF.slice(0, 1);
      barVisibilityMock.battery = { ...barVisibilityMock.battery, pluggedIn: false };
      await emit("file-shelf-changed");
    });
    await settle(1600);
    check(bar().includes("shelf") && bar().includes("battery") && bar().includes("forecast"), "Visible conditional icons never auto-overflow with permanent icons");
    await drag(item("bar", "shelf", true), document.querySelector(".page-bar-order [data-reorder-zone='drawer']")!, undefined);
    check(saved().pageDrawer.includes("shelf"), "Conditional entries can be moved manually from the settings list");
    await act(async () => { barVisibilityMock.shelf = []; await emit("file-shelf-changed"); });
    await settle(200);
    await click(".dot-button--drawer");
    check(!cells().includes("shelf") && saved().pageDrawer.includes("shelf"), "A conditional drawer entry hides without losing its saved location");
    await keyDown(button()!, "Escape");

    await act(async () => {
      delete barDrawerMock.registry.installed.a;
      barDrawerMock.registry.installed.fresh = plugin("fresh");
      await emit("plugins-changed");
    });
    await settle(600);
    check(!saved().pageOrder.includes("plugin:a") && !saved().pageDrawer.includes("plugin:a")
      && saved().pageDrawer[0] === "plugin:fresh", "Plugin uninstall removes both placements; a new install appends then overflows to the front");
    await act(async () => setClockWeatherSettings({ showWeather: false }));
    await click(".dot-button--drawer");
    check(!bar().includes("forecast") && !cells().includes("forecast"), "Disabling the weather feature hides it in either place");
    results.dataset.result = "passed";
    results.textContent = messages.join("\n");
  } catch (error) {
    results.dataset.result = "failed";
    results.textContent = `${messages.join("\n")}\nFAIL ${error}`;
  }
}
