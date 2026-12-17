// ?media=playing|paused|nocover|long|nolyrics|none, ?lyrics=0, ?empty=1, ?lang=en, ?detached=1, ?capsule=1 and ?test=1 configure the tour.
import { checkClockWeatherIsland, clockWeatherMock, collapsedBarOrder } from "./clockWeatherIsland";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { trackIslandTopEdge } from "../../src/windows/island/topEdge";
import { checkIslandTourPageButtons } from "./islandTourPageButtons"; import { barVisibilityMock, checkBarVisibilityTour, prepareBarVisibility } from "./islandTourBarVisibility"; import { barDrawerMock, checkBarDrawerTour, prepareBarDrawer } from "./islandTourBarDrawer";
import { checkExpandedIslandGestures, clickIslandControl, dragIslandFrom } from "./islandTourGestures";
import { checkAgentVisibleRows } from "./islandTourAgentRows";
import { checkTuckMorph } from "./islandTourTuck";
import { checkCollapsedShape, checkIslandShapeMotion } from "./islandTourShape"; import { checkStructuralClip } from "./islandTourScrollGuard";
import { checkCollapsedItemSwitch } from "./islandTourCollapsedItem"; import { checkIslandAutoWidth } from "./islandTourAutoWidth";
import { checkMusicWaveform } from "./islandTourMusicWaveform";
import { checkClassicShoulders, checkGlassShoulders, checkMaterial, checkTone } from "./islandTourTheme";
import { prepareTourGlassBackdrop, runShoulderFixture } from "./islandTourShoulders";
import { installTourPlugins, tourOffice } from "./islandTourOffice";
import { TOUR_CLIPBOARD, TOUR_KIMI_USAGE, TOUR_LRC, TOUR_TRANSLATION, TOUR_MAIL, TOUR_QQ_ITEMS, TOUR_SHELF, TOUR_TODOS, tourMediaState, tourSessions, type TourMedia } from "./islandTourMocks";
import { prepareBatteryTour, runBatteryTour, tourBattery } from "./islandTourBattery";
const query = new URLSearchParams(location.search);
const automated = query.has("test");
const empty = query.has("empty");
let media = (query.get("media") ?? "playing") as TourMedia;
const customNotch = query.has("notch");
const fontPercent = Number(query.get("font")) || 100;
// ?theme=dark|light|system picks the colour scheme; ?bg=FFFFFF sets the background and ?material=classic|liquidGlass|frostedGlass the material.
const tuckStyle = query.get("tuck") ?? "edge";
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: automated });
// The tour writes the island's own keys; whatever the browser profile had comes back on leaving.
const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
const restore = () => {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) localStorage.removeItem(key);
  for (const [key, value] of original) localStorage.setItem(key, value);
};
window.addEventListener("beforeunload", restore);
for (const key of original.keys()) localStorage.removeItem(key);
const today = new Date();
const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
localStorage.setItem(LOCALE_STORAGE_KEY, query.get("lang") === "en" ? "en" : "zh-CN");
localStorage.setItem("fly-island-current-date", date);
// This tour exercises the embedded settings page even though new users get a separate window.
localStorage.setItem("fly-island-detached-settings", "false");
installTourPlugins();
localStorage.setItem("fly-island-todos", JSON.stringify(empty ? [] : TOUR_TODOS));
localStorage.setItem("fly-island-qq-notification-access-requested", "true");
// Lyrics are looked up online unless ?lyrics=0; the mock answers for 晴天 only.
// ?cover=1 shows the song's cover on the collapsed island; ?priority=lyrics,agent,todo reorders it,
// ?layout=music,text,mail,shelf,agents arranges it; ?scale=0.85…1.2 sets the expanded size.
localStorage.setItem("fly-island-settings", JSON.stringify({
  ...(query.get("scale") ? { expandedScale: Number(query.get("scale")) } : {}), ...prepareBatteryTour(query),
  ...(customNotch ? { collapsedAutoWidth: false, collapsedWidth: 240, collapsedHeight: 32 } : {}),
  islandFontPercent: fontPercent,
  ...(query.get("theme") ? { colorScheme: query.get("theme") } : {}),
  ...(query.get("bg") ? { islandBackgroundColor: `#${query.get("bg")}` } : {}),
  ...(query.get("material") ? { material: query.get("material") } : {}), ...(query.get("opacity") ? { opacity: Number(query.get("opacity")) } : {}), ...(query.get("corner") ? { islandCornerShape: query.get("corner") } : {}),
  topEdgeShoulders: query.has("shoulders") || query.has("shoulderSweep") || query.has("shapePerf"), topEdgeShoulderSize: 20,
  ...(query.has("capsule") ? { islandShape: "capsule" } : {}),
  tuckStyle,
  headerWheelPages: true, ctrlWheelPages: true,
  pageButtonStyle: query.get("pageButtons") === "iconLabel" ? "iconLabel" : "capsule",
  // The waiting session would pop the Agent page open at a random moment and race the geometry checks.
  agentAlertWaiting: false, agentAlertCompleted: false, agentAlertFailed: false,
  lyricsOnline: query.get("lyrics") !== "0",
  collapsedShowCover: query.get("cover") === "1",
  ...(query.get("priority") ? { collapsedPriority: query.get("priority")!.split(",") }
    : query.has("centeredClock") ? { collapsedPriority: ["centeredClock", "agent", "lyrics", "todo"] } : query.has("musicWaveform") ? { collapsedPriority: ["lyrics", "agent", "todo"] } : {}),
  ...(query.get("layout") ? { collapsedLayout: query.get("layout")!.split(",") } : {}),
}));
// A colour of the user's own survives the one-time colour refresh (storage.ts) as it would for a real user.
if (query.has("bg")) localStorage.setItem("fly-island-color-refresh-v1", "1");
if (query.has("detached")) localStorage.setItem("fly-island-position", JSON.stringify({ x: 300, y: 60 }));
if (query.has("barDrawer")) prepareBarDrawer(); else if (query.has("barVisibility")) prepareBarVisibility();
const barFixture = query.has("barVisibility") || query.has("barDrawer");
let revision = 0;
const windowDrags: Record<string, unknown>[] = [];
let interaction: Record<string, unknown> = {};
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  switch (command) {
    case "get_current_weather": return clockWeatherMock.current();
    case "get_weather_forecast": return clockWeatherMock.forecast();
    case "get_workbuddy_usage": return { status: "signedOut" }; case "get_plugins": return query.has("barDrawer") ? structuredClone(barDrawerMock) : { registry: { installed: {}, developerMode: false, indexUrl: "" }, live: {} };
    case "get_office_im_state": case "set_office_im_enabled": case "clear_office_im": return tourOffice(empty);
    case "plugin:app|version": return "3.0.9";
    case "get_media_diagnostics": return { players: [] };
    case "get_media_shortcut_errors": return {};
    case "get_launch_at_startup": return false;
    case "get_default_todo_save_directory": return "D:\\Notes";
    case "get_clipboard_history": return empty ? { ...TOUR_CLIPBOARD, items: [] } : TOUR_CLIPBOARD;
    case "delete_clipboard_history_items": return { ...TOUR_CLIPBOARD, items: TOUR_CLIPBOARD.items.filter((item) => !(args.ids as string[]).includes(item.id)) };
    case "read_clipboard_history_image": return TOUR_CLIPBOARD.items.find((item) => item.id === args.id)?.image?.thumbnailDataUrl ?? "";
    case "set_file_shelf_options": return barFixture ? { items: barVisibilityMock.shelf } : null;
    case "get_file_shelf": return { items: barFixture ? barVisibilityMock.shelf : empty ? [] : TOUR_SHELF };
    case "list_agent_sessions": return empty || query.has("autoWidth") ? [] : tourSessions(args.native);
    case "get_kimi_usage": return empty ? null : TOUR_KIMI_USAGE; case "get_zcode_usage": return null;
    case "agent_sessions_in_front": return [];
    case "agent_approval_pending": return [];
    case "list_plugin_views": return { views: [], status: [] };
    case "get_agent_status": return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: empty ? "idle" : "running", updatedAt: Date.now() }, updatedAt: Date.now(), statusPath: "" };
    case "get_media_state":
    case "media_play_pause":
    case "media_next":
    case "media_previous": return tourMediaState(empty ? "none" : media, query.has("musicWaveform"));
    case "get_audio_level": return { active: media !== "paused" && media !== "none" && !empty, peak: 0.4 + Math.random() * 0.4, updatedAt: Date.now() };
    case "get_lyrics": return (args.query as { title?: string } | undefined)?.title === "晴天" ? { source: "lrclib", lrc: TOUR_LRC, translation: query.has("musicWaveform") ? TOUR_TRANSLATION : null } : null;
    case "get_foreground_fullscreen": return { active: false, onIslandMonitor: false };
    case "set_island_interaction": interaction = args; return "disabled";
    case "start_island_drag": windowDrags.push(args); return null;
    case "get_island_top_attachment": return !query.has("detached");
    case "get_notification_capture_config": return { enabled: false, captureSound: "off", apps: [] };
    case "get_captured_notifications": case "get_notification_history": case "list_notification_app_entries": return [];
    case "set_qq_notifications_enabled":
    case "get_qq_notification_state": return { revision: ++revision, enabled: true, status: "listening", items: empty ? [] : TOUR_QQ_ITEMS, error: null };
    case "set_wechat_reminders_enabled": return { revision: ++revision, enabled: true, status: "listening", pending: false, lastAttentionAt: null, error: null, previewEnabled: false, previewStatus: "off", hideMinimizedTaskbar: false, messages: [] };
    case "get_qq_mail_state": return empty ? [] : TOUR_MAIL;
    case "has_translation_secret": return false;
    case "set_translation_shortcut": return args.shortcut;
    case "read_translation_clipboard": return "";
    case "updater_configured": return query.has("update") && !empty;
    case "updater_check": return { version: "3.0.10", body: null };
    case "updater_download": return null;
    case "get_agent_hooks_state": return { claudeCode: "installed", codex: "installed" };
    case "get_reply_marker_state": return { installed: false, outdated: false, path: "", content: "" };
    case "plugin:window|is_visible": return true;
    default: return command === "get_notebook_battery" ? barFixture ? barVisibilityMock.battery : tourBattery(args.includeDetails === true, query.get("battery")) : null;
  }
}, { shouldMockEvents: true });
mockWindows("main");
// Initialize the updater after IPC mocks exist, so ?update=1 exercises its real startup path.
const { IslandApp } = await import("../../src/windows/island/IslandApp");
// As main.tsx does: the attached / detached look follows the (mocked) native answer.
trackIslandTopEdge();

const root = createRoot(document.getElementById("root")!);
const mount = () => root.render(<StrictMode><I18nProvider><IslandApp /></I18nProvider></StrictMode>);
const results = document.getElementById("results")!;
const messages: string[] = [];
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  messages.push(`PASS ${message}`);
};
const settle = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const click = async (selector: string) => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  await act(async () => { clickIslandControl(element); });
  // The island's height and radius animate for 560ms; measure once they have settled.
  await settle(700);
};

const checkShapeMotion = (expectedSeconds: number) => checkIslandShapeMotion(expectedSeconds, interaction, check);
/** Elements of the open page that reach outside the island's box, or past its rounded bottom corners. */
function strays() {
  const island = document.querySelector<HTMLElement>(".island")!;
  const box = island.getBoundingClientRect();
  const radius = Number.parseFloat(getComputedStyle(island).borderBottomLeftRadius) || 0;
  // The page panel is scaled (the expanded size); the island's own box and radius are not.
  const panel = document.querySelector<HTMLElement>(".island__expanded")!;
  const scale = panel.getBoundingClientRect().width / panel.offsetWidth || 1;
  const out: string[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(".island__content > *, .island__content > * > *")) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const name = element.className.toString().split(" ")[0] || element.tagName;
    if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.bottom > box.bottom + 0.5) out.push(`${name} outside`);
    // A box whose bottom corner sits inside the island's corner square must itself be rounded enough.
    const inCornerX = Math.min(rect.left - box.left, box.right - rect.right);
    const inCornerY = box.bottom - rect.bottom;
    if (inCornerX < radius && inCornerY < radius) {
      // The island's corner, |x|^n + |y|^n <= r^n with n = 2^1.6 (about 3), from the corner's centre.
      const dx = radius - inCornerX;
      const dy = radius - inCornerY;
      const own = (Number.parseFloat(getComputedStyle(element).borderBottomLeftRadius) || 0) * scale;
      // The element's own corner pulls its outermost point in by about 0.16 of its radius on each axis.
      const pull = own * 0.16;
      if ((dx - pull) ** 3 + (dy - pull) ** 3 > radius ** 3 && getComputedStyle(element).backgroundColor !== "rgba(0, 0, 0, 0)") out.push(`${name} past the corner`);
    }
  }
  return out;
}
if (query.has("shoulderSweep") || query.has("shapePerf")) {
  mount(); await runShoulderFixture(query, results);
} else if (!automated) {
  mount();
  results.remove();
} else if (barFixture) { await (query.has("barDrawer") ? checkBarDrawerTour : checkBarVisibilityTour)({ mount, click, settle, check, results, messages }).finally(restore);
} else if (query.get("pageButtons") === "iconLabel") {
  await checkIslandTourPageButtons({ mount, click, settle, check, results, messages }).finally(restore);
} else if (query.has("battery")) { await runBatteryTour(query, mount, click, results, restore);
} else if (query.has("autoWidth") || query.has("musicWaveform")) {
  try {
    if (query.has("musicWaveform")) await checkMusicWaveform({ mount, click, settle, check, setMedia: (value) => { media = value; } });
    else await checkIslandAutoWidth({ mount, unmount: () => root.render(null), settle, check });
    results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`; results.dataset.result = "passed";
  }
  catch (error) { results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`; results.dataset.result = "failed"; } finally { restore(); }
} else {
  try {
    await act(async () => { mount(); });
    await settle(300); if (query.has("glassBackdrop")) prepareTourGlassBackdrop();
    if (query.has("cycle")) await checkCollapsedItemSwitch(check, settle);
    const island = () => document.querySelector<HTMLElement>(".island")!;
    const panel = () => document.querySelector<HTMLElement>(".island__expanded")!;
    if (query.has("clockWeather") || query.has("centeredClock")) await checkClockWeatherIsland(check, settle, windowDrags);
    const collapsed = island().getBoundingClientRect();
    const collapsedRadius = Number.parseFloat(getComputedStyle(island()).borderBottomLeftRadius);
    const expectedHeight = customNotch ? 32 : 38;
    checkShapeMotion(0.38);
    checkCollapsedShape(query.has("capsule"), { island: island(), expectedHeight, interaction, check });
    if (query.has("classicShoulders")) checkClassicShoulders(check);
    const bar = document.querySelector<HTMLElement>(".island__collapsed")!;
    if (customNotch) {
      const title = bar.querySelector<HTMLElement>(".island__agent-session, .island__active-task, .island__todo-count, .collapsed-lyric")!;
      check((collapsed.width === 240 || query.has("clockWeather") && collapsed.width <= 480) && interaction.collapsedWidth === collapsed.width && interaction.collapsedHeight === expectedHeight &&
        Math.abs(parseFloat(getComputedStyle(title).fontSize) - 13 * fontPercent / 100) < 0.01,
      "自定义刘海尺寸同时传给原生窗口，文字使用独立字号");
    }
    const barItems = [...bar.querySelectorAll<HTMLElement>("button, .island__pulse")].map((item) => item.getBoundingClientRect()).filter((rect) => rect.width > 0);
    check(barItems.every((rect) => rect.left >= collapsed.left + 10 && rect.right <= collapsed.right - 10), "收起的岛上的内容离两侧圆角有距离"); checkStructuralClip(check);

    if (query.has("update")) {
      check(document.querySelector(".dot-button--todo .island-update-dot") && document.querySelector(".island__collapsed .island-update-dot"),
        "新更新在待办入口和收起的岛上都显示红点");
    }
    await click(".island__open-button");
    check(island().classList.contains("island--expanded"), "点击后展开");
    check(panel().dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 })), "展开态的滚轮不被岛拦下");
    if (query.has("update")) {
      await click(".dot-button--todo");
      check(document.querySelector(".dot-button--todo .island-update-dot") && document.querySelector(".todo-update-dot"),
        "进入待办后入口红点和更新按钮红点都保留，直到安装");
    }
    checkShapeMotion(0.56);
    if (query.has("theme") || query.has("bg")) checkTone(check, query.get("theme") === "light" || (query.get("bg") ?? "").toUpperCase() === "FFFFFF");
    if (query.get("material") && query.get("material") !== "classic") checkMaterial(check, query.get("material")!); if (query.has("glassBackdrop")) checkGlassShoulders(check);
    const panelMotion = getComputedStyle(panel());
    check(panelMotion.transitionProperty === "opacity, transform" && panelMotion.transitionDuration === "0.24s, 0.42s"
      && panelMotion.transitionDelay === "0.12s, 0.08s", "展开面板完整淡入，保留原时长与延迟");
    check(Number.parseFloat(getComputedStyle(island()).borderBottomLeftRadius) > collapsedRadius, "展开后的圆角比收起时更大");
    await checkTuckMorph({ tuckStyle, island, check, settle, interaction: () => interaction, click, checkShapeMotion });
    check(interaction.isTucked === false && interaction.animatePosition === true, "从贴边滑出请求保留位置动画");
    // The page dots can be dragged into another order, which is saved; the drag opens no page.
    const dotOrder = () => [...document.querySelectorAll<HTMLElement>(".editor-dots .dot-button[data-reorder-id]")].map((dot) => dot.dataset.reorderId);
    const pageBefore = island().className;
    const drag = async (from: string, to: string) => {
      const source = document.querySelector<HTMLElement>(from)!;
      const target = document.querySelector<HTMLElement>(to)!.getBoundingClientRect();
      const start = source.getBoundingClientRect();
      const fire = (type: string, x: number) => source.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: start.top + start.height / 2 }));
      await act(async () => { fire("pointerdown", start.left + 2); });
      await act(async () => { fire("pointermove", start.left + 10); });
      await act(async () => { fire("pointermove", target.left + target.width / 2); });
      await act(async () => { fire("pointerup", target.left + target.width / 2); source.click(); });
    };
    await drag(".dot-button--todo", ".dot-button--clipboard");
    const savedOrder = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").pageOrder as string[] | undefined;
    const visibleOrder = `music,clipboard,todo,shelf,translation,qq${query.has("clockWeather") ? ",forecast" : ""}`;
    check(dotOrder().join() === visibleOrder && savedOrder?.filter((id) => dotOrder().includes(id)).join() === visibleOrder && savedOrder?.length === 7 + 2 * Number(query.has("clockWeather") || query.has("centeredClock")) && (!query.has("centeredClock") || savedOrder.includes("forecast")) && island().className === pageBefore,
      `拖动页面圆点可以调整顺序并保存，拖完不切页（${dotOrder().join()}）`);
    await drag(".dot-button--todo", ".dot-button--music");
    check(dotOrder()[0] === "todo", "圆点可以拖回原来的位置");
    // Translation is one of the page capsules on the left; the header's old button is gone.
    await click(".dot-button--translation");
    check(!document.querySelector(".island-translate-button")
      && document.querySelector(".dot-button--translation")?.getAttribute("aria-current") === "page"
      && document.querySelector(".island__expanded .translation-panel") !== null,
      "翻译是左侧的页面胶囊，点它打开岛内翻译页，顶栏右边不再有翻译按钮");
    // Focusing the source box while the shape is still short must not scroll the clipped panel:
    // that scroll ran back to 0 as the island grew and read as the page rushing downwards.
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
    check([".island__surface", ".island__expanded", ".island__content"].every((selector) => document.querySelector(selector)!.scrollTop === 0),
      "打开翻译页聚焦输入框时不滚动岛屿，不会往下冲");

    act(() => { document.querySelector<HTMLElement>(".dot-button--shelf")!.click(); });
    check(document.querySelector<HTMLElement>(".island__content")!.getAnimations().some((animation) =>
      animation.effect?.getTiming().duration === 220), "翻页保留 220ms 面板淡入动画");
    await settle(700);
    // Short capsules have a stable hit area; only the coloured shape rises and grows.
    const dots = [...document.querySelectorAll<HTMLElement>(".dot-button")];
    check(dots.every((dot) => dot.offsetWidth === 24 && dot.offsetHeight === 34 && !dot.textContent && dot.dataset.tip
      && getComputedStyle(dot, "::before").width === "18px" && getComputedStyle(dot, "::before").height === "12px"
      && getComputedStyle(dot, "::after").content.includes(dot.dataset.tip)
      && getComputedStyle(dot, "::after").transitionDelay === "0s"),
      "页面入口是短胶囊，点击区域固定，上方的页面名没有显示延迟");
    const dotBox = dots[1].getBoundingClientRect();
    await act(async () => { dots[1].focus(); });
    await settle(240);
    const dock = new DOMMatrixReadOnly(getComputedStyle(dots[1], "::before").transform);
    const tip = getComputedStyle(dots[1], "::after");
    const tipHeight = [tip.height, tip.paddingTop, tip.paddingBottom, tip.borderTopWidth, tip.borderBottomWidth]
      .reduce((sum, value) => sum + parseFloat(value), 0);
    const panelScale = panel().getBoundingClientRect().width / panel().offsetWidth;
    const tipTop = dotBox.bottom - (parseFloat(tip.bottom) + tipHeight) * panelScale;
    const reduceDockMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dockMotionFitsPreference = reduceDockMotion ? dock.a === 1 && dock.f === 0 : dock.a > 1.3 && dock.f < -2;
    check(dockMotionFitsPreference && getComputedStyle(dots[1]).transform === "none"
      && dots[1].getBoundingClientRect().width === dotBox.width && tip.opacity === "1"
      && tipTop >= island().getBoundingClientRect().top,
      `键盘聚焦显示名称且遵循减少动画（${reduceDockMotion}）；命中区不动、名称不裁切（${dock.a}, ${dock.f}, ${tipTop.toFixed(1)}px）`);
    dots[1].blur();
    const tiles = [...document.querySelectorAll<HTMLElement>(".shelf-item")].map((tile) => tile.getBoundingClientRect());
    const list = document.querySelector<HTMLElement>(".shelf-list")!;
    check(tiles.length === 3 && tiles.every((tile) => Math.abs(tile.top - tiles[0].top) < 1) && document.querySelector(".shelf-slot")
      && panel().offsetHeight === 226 && list.scrollHeight <= list.clientHeight,
      `文件中转是一排图块，页面高度正好放下这一排（${panel().offsetHeight}px）`);

    const pages: Array<[string, string]> = [
      [".dot-button--todo", "待办"],
      [".dot-button--music", "音乐"],
      [".dot-button--clipboard", "剪贴板"],
      [".dot-button--shelf", "文件中转"],
      [".island__agent-button", "AI Agent"],
      [".dot-button--messages", "消息"],
      [".dot-button--translation", "翻译"],
      [".island-settings-button", "设置"],
    ];
    for (const [selector, name] of pages) {
      await click(selector);
      const found = strays();
      check(found.length === 0, `${name}页：内容都在岛的圆角形状里${found.length ? `（${found.join("、")}）` : ""}`);
      // Pages may reach a little into the island's 20px side padding (the Agent list does, for
      // its hover highlight), never closer than 8px to the island's edge.
      const edge = island().getBoundingClientRect();
      const tight = [...document.querySelectorAll<HTMLElement>(".island__content *")].filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden" &&
          (rect.left < edge.left + 8 || rect.right > edge.right - 8) && !element.closest("[aria-hidden='true']");
      });
      check(tight.length === 0, `${name}页：没有内容挤到岛的边缘${tight.length ? `（${tight[0].className}）` : ""}`);
    }
    // Settings is open last: the island's height follows the settings page shown, within its cap.
    await click(".settings-sidebar__item[data-category='todos']");
    // The page panel's own height (it is scaled, the shape around it is not), so the check holds
    // at every expanded size.
    const short = panel().offsetHeight;
    await click(".settings-sidebar__item[data-category='messages']");
    const tall = panel().offsetHeight;
    check(short >= 340 && short <= tall && tall <= 560 && (short < tall || short === 560),
      `设置页按内容定高，到 560px 上限后滚动（待办 ${short}px，消息 ${tall}px）`);
    // Appearance → Collapsed island: three items in order, moved with the arrow keys on a handle.
    await click(".settings-sidebar__item[data-category='appearance']");
    const capsule = document.querySelector<HTMLButtonElement>('[aria-label="页面按钮"] button:first-child')!;
    const forecastButtonCount = query.has("clockWeather") ? 1 : 0;
    check(capsule.getAttribute("aria-pressed") === "true" && document.querySelectorAll(".dot-button--capsule").length === 6 + forecastButtonCount, "已保存为胶囊的页面按钮保持胶囊（含消息）");
    await click('[aria-label="页面按钮"] button:nth-child(2)');
    const savedStyle = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").pageButtonStyle;
    check(document.querySelectorAll(".dot-button--icon svg, .island__agent-button svg.lucide-bot").length === 7 + forecastButtonCount &&
      document.querySelectorAll(".agent-page-preview__dots svg").length === 6 + forecastButtonCount && dotOrder().every((page) => document.querySelector(`.agent-page-preview__page--${page === "qq" ? "messages" : page} svg`)) && savedStyle === "icon", "入口切换为图标，外观预览只绘制实际可见的页面入口并与保存同步");
    await click('[aria-label="页面按钮"] button:first-child');
    const priority = () => [...document.querySelectorAll<HTMLElement>(".reorder-list__item:not(.page-bar-order .reorder-list__item)")].map((item) => item.dataset.reorderId);
    check(priority().join() === (query.has("centeredClock") ? "centeredClock,agent,lyrics,todo" : "agent,lyrics,todo"), `外观页列出优先级（${priority().join()}；安装=${localStorage.getItem("fly-island-native-plugins")}）`);
    await act(async () => {
      document.querySelector<HTMLElement>(".reorder-list__handle:not(.page-bar-order .reorder-list__handle)")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    const savedPriority = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").collapsedPriority as string[] | undefined, expectedPriority = query.has("centeredClock") ? "agent,centeredClock,lyrics,todo" : "lyrics,agent,todo";
    check(priority().join() === expectedPriority && savedPriority?.join() === (query.has("centeredClock") ? expectedPriority : `${expectedPriority},centeredClock`), "按方向键调整顺序并保存");
    // Appearance → On the island: the music waveform moved left of the light and the text sits on
    // the collapsed island's left.
    for (let step = 0; step < (query.has("centeredClock") ? 6 : 5); step++) {
      await act(async () => {
        document.querySelector<HTMLElement>(".collapsed-layout__slot--music")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      });
    }
    const savedLayout = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").collapsedLayout as string[] | undefined;
    check(savedLayout?.filter((slot) => slot !== "centeredClock" && slot !== "offWorkCountdown").join() === "music,pulse,todoIcon,text,mail,shelf,agents,clock,weather,battery" && collapsedBarOrder().replace("island__todo-icon,", "").startsWith("music-wave-button,island__agent-light,island__text-slot"),
      `岛上的排列：音乐波形移到文字左边，收起的岛也跟着变（${collapsedBarOrder()}）`);
    await click(".settings-sidebar__item[data-category='general']");
    const lockSwitch = () => [...document.querySelectorAll<HTMLElement>(".settings-row")]
      .find((row) => row.querySelector(".settings-row__title")?.textContent === "锁定小岛位置")!.querySelector<HTMLInputElement>("[role='switch']")!;
    await act(async () => { lockSwitch().click(); });
    check(interaction.positionLocked === true, "锁定位置同步到原生窗口");
    await click(".island__collapse-target");
    checkShapeMotion(0.38);
    await dragIslandFrom(".island__open-button");
    await dragIslandFrom(".island__open-button", true);
    check(windowDrags.length === 0 && (query.has("capsule") || !island().classList.contains("island--detached")), "锁定后普通拖动和 Ctrl 拖动都不会移动或改变小岛的贴顶状态");
    await click(".island__open-button");
    check(island().classList.contains("island--expanded"), "锁定位置仍可点击展开小岛");
    await dragIslandFrom(".island__content", true);
    check(windowDrags.length === 0, "锁定位置后展开内容区也不能用 Ctrl 拖动");
    await click(".island-settings-button");
    await click(".settings-sidebar__item[data-category='general']");
    await act(async () => { lockSwitch().click(); });
    check(interaction.positionLocked === false, "解除锁定同步到原生窗口");
    await click(".island__collapse-target");
    await dragIslandFrom(".island__open-button");
    check(windowDrags.length === 1, "解除锁定后可以再次拖动小岛");
    await checkExpandedIslandGestures(click, check, windowDrags);
    if (fontPercent === 120) await checkAgentVisibleRows(click, check);
    results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`;
    results.dataset.result = "passed";
  } catch (error) {
    results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
    results.dataset.result = "failed";
  } finally {
    restore();
  }
}
