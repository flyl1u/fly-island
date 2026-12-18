import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { getQuickLinksIslandHeight } from "../../src/features/quick-links/islandHeight";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import { useQuickLinkEditorHeight } from "../../src/features/quick-links/useQuickLinks";
import {
  QUICK_LINKS_ACTIVE_TAB_KEY, QUICK_LINKS_KEY, QUICK_LINKS_NAMES_HIDDEN_KEY,
  QUICK_LINKS_ORDER_UNLOCKED_KEY, QUICK_LINKS_TABS_KEY,
} from "../../src/features/quick-links/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const makeLink = (id: string, index: number, tab: string, source = "letter") => ({
  id, name: `站${index}`, url: `https://${id}.example/`, icon: { source }, color: "#5fa8e8", tab,
});

function EditorHeightProbe() {
  const height = useQuickLinkEditorHeight();
  return <span data-editor-height={height ?? ""} hidden />;
}
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([
  makeLink("one", 1, "default", "site"),
  ...Array.from({ length: 12 }, (_, index) => makeLink(`three-${index}`, index + 1, "three")),
  ...Array.from({ length: 16 }, (_, index) => makeLink(`many-${index}`, index + 1, "many")),
]));
localStorage.setItem(QUICK_LINKS_TABS_KEY, JSON.stringify([
  { id: "default", name: "一行" }, { id: "three", name: "三行" }, { id: "many", name: "四行" },
]));
localStorage.setItem(QUICK_LINKS_ACTIVE_TAB_KEY, "default");
localStorage.removeItem(QUICK_LINKS_ORDER_UNLOCKED_KEY);
localStorage.removeItem(QUICK_LINKS_NAMES_HIDDEN_KEY);
mockIPC(() => null);

const messages: string[] = [];
const check = (ok: boolean, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
const root = createRoot(document.getElementById("fixture")!);
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const panel = () => island().querySelector<HTMLElement>(".quick-links-island")!;
const eyeButton = () => island().querySelector<HTMLButtonElement>(".quick-links-island__eye")!;
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const tabButton = (label: string) => [...island().querySelectorAll<HTMLButtonElement>(".quick-links-tab")]
  .find((button) => button.textContent === label)!;
const fitHeight = (count: number) => { island().style.height = `${getQuickLinksIslandHeight(count) - 86}px`; };

async function run() {
  await act(async () => {
    root.render(
      <StrictMode>
        <I18nProvider>
          <div className="quick-links-island-test"><QuickLinksIslandPanel /><EditorHeightProbe /></div>
        </I18nProvider>
      </StrictMode>,
    );
  });

  const lock = island().querySelector<HTMLElement>(".quick-links-island__lock")!;
  const lockRect = lock.getBoundingClientRect();
  const eyeRect = eyeButton().getBoundingClientRect();
  check(eyeRect.left >= lockRect.right - 0.5
    && Math.abs((eyeRect.top + eyeRect.height / 2) - (lockRect.top + lockRect.height / 2)) < 1
    && eyeButton().getAttribute("aria-label") === "隐藏图标名称",
  "搜索框锁定图标右侧有眼睛图标，垂直对齐");

  // The page keeps a side inset (and clips horizontally), so the search field's rounded ends,
  // cast shadow and 3px focus ring are no longer sliced flat at the scroll container's edges.
  const searchRow = island().querySelector<HTMLElement>(".quick-links-island__search")!;
  const pageBox = panel().getBoundingClientRect();
  const searchBox = searchRow.getBoundingClientRect();
  const pageStyle = getComputedStyle(panel());
  const insetLeft = searchBox.left - pageBox.left;
  const insetRight = pageBox.right - searchBox.right;
  check(parseFloat(pageStyle.paddingLeft) >= 6 && parseFloat(pageStyle.paddingRight) >= 6
    && insetLeft >= 6 && insetRight >= 6 && Math.abs(insetLeft - insetRight) < 0.6
    && pageStyle.overflowX === "hidden"
    && getComputedStyle(searchRow).borderRadius !== "0px",
  "搜索框左右与页面边缘留有对称内边距，圆角、投影与聚焦光环不再被左右裁切");

  // Legacy "site" icons read as letter tiles now: a code-drawn gradient material with the initial.
  const fallbackTile = island().querySelector<HTMLElement>(".quick-links-tile .quick-link-icon")!;
  check(fallbackTile.classList.contains("quick-link-icon--letter")
    && fallbackTile.textContent === "站"
    && (fallbackTile.getAttribute("style") ?? "").includes("linear-gradient"),
  "旧版官方图标读取为文字图标，底色为代码生成的渐变材质");

  const tileName = () => island().querySelector<HTMLElement>(".quick-links-tile__name")!;
  const tileBefore = island().querySelector<HTMLElement>(".quick-links-tile")!.getBoundingClientRect();
  check(getComputedStyle(tileName()).visibility === "visible"
    && eyeButton().getAttribute("aria-pressed") === "false",
  "默认显示图标名称，眼睛按钮未按下");
  await click(eyeButton());
  const tileAfter = island().querySelector<HTMLElement>(".quick-links-tile")!.getBoundingClientRect();
  check(island().querySelector(".quick-links-island--names-hidden") !== null
    && getComputedStyle(tileName()).visibility === "hidden"
    && eyeButton().getAttribute("aria-pressed") === "true"
    && localStorage.getItem(QUICK_LINKS_NAMES_HIDDEN_KEY) === "true",
  "点击眼睛后隐藏图标名称，状态写入存储");
  check(Math.abs(tileAfter.height - tileBefore.height) < 0.5
    && Math.abs(tileAfter.top - tileBefore.top) < 0.5,
  "隐藏名称后图标位置与占位不变，不引起跳动");
  await click(eyeButton());
  check(getComputedStyle(tileName()).visibility === "visible"
    && localStorage.getItem(QUICK_LINKS_NAMES_HIDDEN_KEY) === "false",
  "再次点击眼睛恢复显示图标名称");

  // Context menus close on Escape without handing the key to the island-wide collapse handler.
  const contextIcon = island().querySelector<HTMLElement>(".quick-links-tile__icon")!;
  const windowKeys: string[] = [];
  const onWindowKey = (event: KeyboardEvent) => { if (event.key === "Escape") windowKeys.push(event.key); };
  window.addEventListener("keydown", onWindowKey);
  try {
    await act(async () => {
      contextIcon.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    check(island().querySelector(".quick-links-tile__actions") !== null, "右键图标打开操作菜单");
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    check(island().querySelector(".quick-links-tile__actions") === null && windowKeys.length === 0,
      "Escape 只关闭图标右键菜单，不会触发整岛收起");
  } finally {
    window.removeEventListener("keydown", onWindowKey);
  }

  fitHeight(1);
  const onePanel = panel();
  check(!island().querySelector(".quick-links-island__grid--scroll")
    && onePanel.scrollHeight <= onePanel.clientHeight + 1,
  "一行图标时内容与页面等高，不出现滚动条");

  await click(tabButton("三行"));
  const tiles = [...island().querySelectorAll<HTMLElement>(".quick-links-tile")];
  const grid = island().querySelector<HTMLElement>(".quick-links-island__grid")!;
  const group = island().querySelector<HTMLElement>(".quick-links-island__group")!;
  check(group.contains(grid) && getComputedStyle(group).padding === "10px"
    && getComputedStyle(group).boxShadow.includes("inset")
    && parseFloat(getComputedStyle(group).borderRadius) >= 8,
  "图标组包在带内描边的玻璃边框内，与文件中转面板材质一致");
  const rowStep = tiles[5].getBoundingClientRect().top - tiles[0].getBoundingClientRect().top;
  const tileHeight = tiles[0].getBoundingClientRect().height;
  check(tiles.length === 12 && parseFloat(getComputedStyle(grid).rowGap) === 14
    && Math.abs(tileHeight - 66) < 0.5 && Math.abs(rowStep - 80) < 0.75,
  "图标行距为 14px（图标高 66 + 行距 14），每行 5 个共三行");
  fitHeight(12);
  const threePanel = panel();
  check(!grid.classList.contains("quick-links-island__grid--scroll")
    && threePanel.scrollHeight <= threePanel.clientHeight + 1
    && Math.abs(threePanel.clientHeight - (getQuickLinksIslandHeight(12) - 86)) < 1,
  "三行图标刚好铺满页面，不出现滚动条");

  await click(tabButton("四行"));
  fitHeight(16);
  const manyPanel = panel();
  const manyGrid = island().querySelector<HTMLElement>(".quick-links-island__grid")!;
  check(manyGrid.classList.contains("quick-links-island__grid--scroll")
    && Math.abs(manyGrid.clientHeight - 226) < 1 && manyGrid.scrollHeight > manyGrid.clientHeight + 1,
  "超过三行（16 个）时网格内部滚动，只露出三行高度");
  check(manyPanel.scrollHeight <= manyPanel.clientHeight + 1,
    "网格内部滚动时页面本身不出现第二条滚动条");

  // The edit view is a studio card: preview stage on the left, fields side by side, pickers below.
  await click(tabButton("一行"));
  fitHeight(1);
  const firstIcon = island().querySelector<HTMLElement>(".quick-links-tile__icon")!;
  await act(async () => {
    firstIcon.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await click(island().querySelector<HTMLButtonElement>(".quick-links-tile__action--edit")!);
  const editor = island().querySelector<HTMLElement>(".quick-links-editor")!;
  const editWrap = island().querySelector<HTMLElement>(".quick-links-island__edit")!;
  const probe = island().querySelector<HTMLElement>("[data-editor-height]")!;
  const reported = () => Number(probe.dataset.editorHeight || 0);
  const fitEdit = () => {
    island().style.height = `${getQuickLinksIslandHeight(1, false, true, reported()) - 86}px`;
  };
  fitEdit();
  check(reported() > 0 && Math.abs(reported() - (Math.ceil(editWrap.getBoundingClientRect().height) + 1)) <= 1,
  "编辑表单把实测高度上报给岛屿，用于自动拉伸页面");
  check(panel().classList.contains("quick-links-island--editing")
    && getComputedStyle(panel()).overflowY === "hidden",
  "编辑页关闭面板滚动，不出现滚动条");
  check(panel().scrollHeight <= panel().clientHeight + 1,
  "打开编辑页时不出现滚动条");
  const constrainedHeight = island().style.height;
  island().style.height = "300px";
  check(getComputedStyle(editWrap).overflowY === "auto"
    && editWrap.scrollHeight > editWrap.clientHeight + 1
    && panel().scrollHeight <= panel().clientHeight + 1,
  "可用高度不足时表单单在内部滚动，不会撑破或裁剪面板");
  island().style.height = constrainedHeight;
  const preview = editor.querySelector<HTMLElement>(".quick-links-editor__preview")!;
  const stageIcon = editor.querySelector<HTMLElement>(".quick-links-editor__stage .quick-link-icon")!;
  const inputs = [...editor.querySelectorAll<HTMLInputElement>(".quick-links-editor__field input")];
  check(preview !== null && preview.getBoundingClientRect().right <= inputs[0].getBoundingClientRect().left
    && Math.abs(stageIcon.getBoundingClientRect().width - 64) < 1,
  "编辑面板左侧为实时预览舞台，图标以 64px 大图展示");
  check(inputs.length === 2
    && Math.abs(inputs[0].getBoundingClientRect().top - inputs[1].getBoundingClientRect().top) < 1
    && inputs[0].getBoundingClientRect().left < inputs[1].getBoundingClientRect().left,
  "网址与名称输入框并排显示在同一行");
  const sources = [...editor.querySelectorAll<HTMLButtonElement>(".quick-links-editor__source")];
  const customSwatch = editor.querySelector<HTMLElement>(".quick-links-editor__swatch--custom");
  const sourceTrack = editor.querySelector<HTMLElement>(".quick-links-editor__sources")!;
  const sourceBoxes = sources.map((button) => button.getBoundingClientRect());
  const trackBox = sourceTrack.getBoundingClientRect();
  const trackStyle = getComputedStyle(sourceTrack);
  check(sources.length === 2
    && sources.map((button) => button.lastElementChild?.textContent).join("|") === "文字|上传"
    && sourceBoxes.every((box) => Math.abs(box.top - sourceBoxes[0]!.top) < 1)
    && sourceBoxes.every((box) => Math.abs(box.width - sourceBoxes[0]!.width) < 1.5)
    && Math.abs((trackBox.right - parseFloat(trackStyle.paddingRight)) - sourceBoxes[1]!.right) < 1.5
    && getComputedStyle(sourceTrack).gridTemplateColumns.split(" ").length === 2
    && editor.querySelector(".quick-links-editor__glyphs") === null,
  "图标来源只保留文字与上传两项，各占一半铺满整行无留白");
  check(customSwatch !== null && customSwatch.querySelector("svg") === null
    && getComputedStyle(customSwatch).backgroundImage.includes("conic-gradient"),
  "自定义颜色按钮使用圆形彩色色轮");
  const colorsRow = editor.querySelector<HTMLElement>(".quick-links-editor__colors-row")!;
  const colorsSection = editor.querySelector<HTMLElement>(".quick-links-editor__colors")!;
  const colorSwatches = [...colorsRow.querySelectorAll<HTMLElement>(".quick-links-editor__swatch")];
  const hexInput = editor.querySelector<HTMLElement>(".quick-links-editor__hex")!;
  const swatchTops = colorSwatches.map((swatch) => swatch.getBoundingClientRect().top);
  const rowRect = colorsRow.getBoundingClientRect();
  const hexRect = hexInput.getBoundingClientRect();
  const sectionRect = colorsSection.getBoundingClientRect();
  const editorRect = editor.getBoundingClientRect();
  check(colorSwatches.length === 11
    && swatchTops.every((top) => Math.abs(top - swatchTops[0]!) < 1)
    && Math.abs((hexRect.top + hexRect.height / 2) - (swatchTops[0]! + 9)) < 2
    && hexRect.right <= rowRect.right - 7
    && Math.abs((rowRect.right + 1) - (editorRect.right - 12)) < 1.5
    && sectionRect.width > editorRect.width - 30,
  "背景颜色区横跨整张卡片，色板与颜色代码排在同一行不折行");
  const stageIconClass = () => editor.querySelector<HTMLElement>(".quick-links-editor__stage .quick-link-icon")!;
  check(getComputedStyle(stageIconClass()).boxShadow.includes("inset")
    && getComputedStyle(stageIconClass()).backdropFilter.includes("blur")
    && getComputedStyle(stageIconClass(), "::after").backgroundImage.includes("linear-gradient"),
  "图标底板为清澈玻璃材质：内高光、背景模糊与渐变玻璃边");
  const beamStyle = getComputedStyle(stageIconClass(), "::before");
  const hoverBeamRules = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].map((rule) => rule.cssText);
    } catch {
      return [];
    }
  }).filter((css) => css.includes(".quick-link-icon::before") && css.includes(":hover"));
  check(beamStyle.animationName === "quick-link-glass-turn" && beamStyle.animationDuration === "16s"
    && hoverBeamRules.length === 0,
  "悬停不再触发图标光晕加速旋转，仅保留图标自身缓慢的液态玻璃光带");
  const paleSwatch = colorsRow.querySelector<HTMLButtonElement>('.quick-links-editor__swatch[aria-label="#d9dde3"]')!;
  await click(paleSwatch);
  check(stageIconClass().classList.contains("quick-link-icon--ink-dark"),
    "选择浅色底色时文字自动切换为深色，保持可读");
  const blueSwatch = colorsRow.querySelector<HTMLButtonElement>('.quick-links-editor__swatch[aria-label="#5fa8e8"]')!;
  await click(blueSwatch);
  check(!stageIconClass().classList.contains("quick-link-icon--ink-dark"),
    "切回深色底色后恢复白色文字");
  const heightBeforeLetter = reported();
  const letterSource = sources.find((button) => button.textContent?.includes("文字"))!;
  check(editor.querySelector(".quick-links-editor__letter-modes") !== null && heightBeforeLetter > 0,
    "文字图标默认展开首字与全称切换");
  await click(letterSource);
  await wait(60);
  fitEdit();
  const editPanel = panel();
  check(Math.abs(reported() - (Math.ceil(editWrap.getBoundingClientRect().height) + 1)) <= 1
    && editPanel.scrollHeight <= editPanel.clientHeight + 1
    && island().style.height !== "",
  "再次点击文字图标切换首字与全称，表单高度自动拉伸且不出现滚动条");
  const fullMode = [...editor.querySelectorAll<HTMLButtonElement>(".quick-links-editor__letter-mode")]
    .find((button) => button.textContent === "全称")!;
  await click(fullMode);
  await wait(60);
  fitEdit();
  const fullSourceIcon = editor.querySelector<HTMLElement>(".quick-links-editor__source--active .quick-link-icon")!;
  const fullPreviewIcon = editor.querySelector<HTMLElement>(".quick-links-editor__stage .quick-link-icon")!;
  check(Math.abs(fullSourceIcon.getBoundingClientRect().width - 32) < 1
    && Math.abs(fullSourceIcon.getBoundingClientRect().height - 32) < 1
    && Math.abs(fullPreviewIcon.getBoundingClientRect().width - 64) < 1,
  "全称文字图标在图源与预览中保持原尺寸，不随容器宽度膨胀");
  await click(editor.querySelector<HTMLButtonElement>(".quick-links-editor__save")!);
  await wait(60);
  // The real island panel is scaled (default 0.91): the reported form height must ignore the
  // transform, otherwise the island stretches short and the form clips into a scrollbar.
  island().style.transform = "scale(0.91)";
  const savedTile = island().querySelector<HTMLElement>(".quick-links-tile__icon")!;
  await act(async () => {
    savedTile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await click(island().querySelector<HTMLButtonElement>(".quick-links-tile__action--edit")!);
  await wait(60);
  fitEdit();
  const reopenedWrap = island().querySelector<HTMLElement>(".quick-links-island__edit")!;
  const reopenedPanel = panel();
  const headerIcon = island().querySelector<HTMLElement>(".quick-links-island__edit-head .quick-link-icon")!;
  check(headerIcon.offsetWidth === 32 && headerIcon.offsetHeight === 32
    && Math.abs(headerIcon.getBoundingClientRect().width - 32 * 0.91) < 1,
  "保存全称文字图标后，编辑页头部图标仍为 32px，不出现巨大图标");
  check(Math.abs(reported() - (reopenedWrap.offsetHeight + 1)) <= 1
    && Math.abs(reopenedWrap.getBoundingClientRect().height - reopenedWrap.offsetHeight * 0.91) < 1
    && reopenedPanel.scrollHeight <= reopenedPanel.clientHeight + 1,
  "面板缩放后仍按未缩放高度拉伸岛屿，编辑页不出现滚动条");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
