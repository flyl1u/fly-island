import { act } from "react";
import { checkCollapsedLayout } from "./settingsCollapsedLayout";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings";
import { commands } from "./settingsMocks";

const element = <T extends HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const click = async (selector: string) => {
  await act(async () => { element<HTMLButtonElement>(selector).click(); });
};
const openPage = (category: string) => click(`.settings-sidebar__item[data-category='${category}']`);
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const storedColors = () => {
  const { islandBackgroundColor, taskTextColor, pulseColor } = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}");
  return { islandBackgroundColor, taskTextColor, pulseColor };
};

export function prepareColorRegression() {
  localStorage.setItem("fly-island-color-refresh-v1", "1");
  localStorage.removeItem("fly-island-color-backup");
  localStorage.removeItem("fly-island-color-presets");
}

async function checkColorInputs(check: (condition: unknown, message: string) => void) {
  check(!document.querySelector(".appearance-color-restore"), "Without a backup, the restore icon is absent");
  const grid = element(".appearance-color-grid");
  const rows = [...grid.querySelectorAll<HTMLElement>(".settings-row")];
  check(rows.length === 4 && rows.every((row) => row.querySelector(".appearance-hex") && row.querySelector("button.settings-color__swatch")),
    "The Colors grid keeps all four hex values and swatches");
  const card = element(".appearance-color-grid").parentElement!;
  const positions = () => rows.map((row) => row.getBoundingClientRect());
  const normal = positions();
  check(normal[0].top === normal[1].top && normal[0].left === normal[2].left && normal[0].left < normal[1].left,
    "The four colors form a two-by-two grid at normal settings width");
  card.style.maxWidth = "335px";
  const narrow = positions();
  check(narrow.every((row, index) => row.left === narrow[0].left && (index === 0 || row.top > narrow[index - 1].top)),
    "The colors stack into one column below 360px");
  card.style.removeProperty("max-width");
  const swatch = element<HTMLButtonElement>(".settings-color__swatch");
  // At 150% Windows scaling Chromium quantizes a 1px border to 0.666667 CSS px.
  check(swatch.getBoundingClientRect().width === 36 && parseFloat(getComputedStyle(swatch).borderTopWidth) > 0, "The round 36px swatch has a visible border");
  const saved = () => JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").islandBackgroundColor;
  const edit = async (value: string, key: string) => {
    await click(".appearance-hex");
    const input = element<HTMLInputElement>("input.appearance-hex");
    await type(input, value);
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  };
  const width = element(".appearance-hex").getBoundingClientRect().width;
  const hexStyle = getComputedStyle(element(".appearance-hex"));
  const titleStyle = getComputedStyle(element(".settings-color").closest(".settings-row")!.querySelector(".settings-row__title")!);
  check(hexStyle.fontFamily === titleStyle.fontFamily && hexStyle.fontWeight === "400" && hexStyle.fontSize === "14px"
    && hexStyle.fontVariantNumeric === "tabular-nums" && hexStyle.color !== titleStyle.color,
    "Hex values use the regular UI font at 14px with tabular digits and muted text");
  await click(".appearance-hex");
  const input = element<HTMLInputElement>("input.appearance-hex");
  check(input.getBoundingClientRect().width === width, "Editing a hex value keeps the control width");
  await type(input, "abc");
  await act(async () => { input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
  check(saved() === "#AABBCC" && element(".appearance-hex").textContent === "#AABBCC", "Blur expands a short hex value and saves it");
  // The embedded settings share the island's native window keydown listener. Exercise real
  // DOM bubbling through React's delegated handler, rather than mocking stopPropagation.
  const windowKeys: string[] = [];
  const onWindowKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === "Escape") windowKeys.push(event.key);
  };
  window.addEventListener("keydown", onWindowKey);
  try {
    for (const key of ["Enter", "Escape"]) document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    check(windowKeys.join() === "Enter,Escape", "The native window listener receives unhandled Enter and Escape");
    windowKeys.length = 0;
    await edit("#2f2f37", "Enter");
    check(saved() === "#2F2F37", "Enter saves a hex value in uppercase");
    await edit("123456", "Escape");
    check(saved() === "#2F2F37", "Escape cancels a hex edit");
    check(windowKeys.length === 0, "React color input stops Enter and Escape before the native window listener can collapse the island");
  } finally {
    window.removeEventListener("keydown", onWindowKey);
  }
  await edit("not a color", "Enter");
  check(saved() === "#2F2F37" && element(".appearance-hex").textContent === "#2F2F37", "Invalid hex input silently rolls back");
  await edit("123456", "Enter");
  // The in-page picker (2026-11-18): dragging on the square reports colours as it goes, before the pointer is let go.
  const swatches = [...document.querySelectorAll<HTMLButtonElement>(".settings-color__swatch")];
  await act(async () => { swatches[1].click(); });
  const area = element<HTMLElement>(".settings-color__area");
  const box = area.getBoundingClientRect();
  const before = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").taskTextColor;
  await act(async () => {
    area.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: box.left + box.width * 0.8, clientY: box.top + box.height * 0.2 }));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const during = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").taskTextColor;
  check(during && during !== before, "The colour picker saves while the pointer is still down");
  await act(async () => { area.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 })); });
  await act(async () => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
  check(!document.querySelector(".settings-color__picker"), "A click outside closes the picker");
  check(!localStorage.getItem("fly-island-color-backup") && !document.querySelector(".appearance-color-restore"),
    "Manual hex and picker edits do not create or overwrite a backup");
}

async function checkColorPresets(check: (condition: unknown, message: string) => void) {
  const saved = () => JSON.parse(localStorage.getItem("fly-island-color-presets") ?? "[]") as { id: string; islandBackgroundColor: string; pageTextColor?: string }[];
  const chips = () => [...document.querySelectorAll<HTMLButtonElement>(".appearance-preset__apply")];
  const plus = () => element<HTMLButtonElement>(".appearance-presets__add");
  const setBackground = async (value: string) => {
    await click(".appearance-hex");
    const input = element<HTMLInputElement>("input.appearance-hex");
    await type(input, value);
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  };
  const expected = storedColors();
  const retired = localStorage.getItem("fly-island-setting-presets");
  check(plus().closest(".settings-row")?.querySelector(".settings-row__title")?.textContent === "预设", "Presets are the last row of the Colors card");
  await click(".appearance-presets__add");
  check(saved().length === 1 && chips().length === 1 && chips()[0].getAttribute("aria-label")?.includes(expected.islandBackgroundColor)
    && chips()[0].getAttribute("aria-label")?.includes(expected.taskTextColor) && chips()[0].getAttribute("aria-label")?.includes(expected.pulseColor),
    "Plus saves a color chip whose accessible label reads all three colors");
  await click(".appearance-presets__add");
  check(saved().length === 1, "Saving identical colors does not duplicate the preset");
  const pageInk = () => JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}").pageTextColor;
  const setPageInk = async (value: string) => {
    const hex = document.querySelectorAll<HTMLButtonElement>(".settings-color .appearance-hex")[3];
    await act(async () => hex.click());
    const input = element<HTMLInputElement>("input.appearance-hex");
    await type(input, value);
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  };
  check(saved()[0].pageTextColor === "", "New presets explicitly save follow-background page text");
  await setPageInk("aabbcc");
  await click(".appearance-presets__add");
  check(saved().length === 2 && saved()[1].pageTextColor === "#AABBCC", "Changing only open page text creates a distinct preset");
  check(chips().every((chip) => new Set(chip.style.background.match(/rgb\([^)]*\)/g)).size === 4) && chips()[1].style.background.includes("rgb(170, 187, 204)"),
    "Preset chips show all four colors, open page text included");
  await act(async () => chips()[0].click());
  check(pageInk() === "", "Applying a preset restores follow-background page text");
  await act(async () => chips()[1].click());
  check(pageInk() === "#AABBCC", "Applying a preset restores custom open page text");
  // Leave one chip for the existing three-color backup checks below.
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".appearance-preset__delete")[1].click());
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".appearance-preset__delete")[1].click());
  const backupBeforeEdit = localStorage.getItem("fly-island-color-backup");
  await setBackground("556677");
  check(localStorage.getItem("fly-island-color-backup") === backupBeforeEdit, "A manual color edit preserves the existing backup");
  const beforeApply = storedColors();
  await click(".appearance-preset__apply");
  check(JSON.stringify(storedColors()) === JSON.stringify(expected)
    && JSON.stringify(JSON.parse(localStorage.getItem("fly-island-color-backup")!)) === JSON.stringify(beforeApply),
    "Applying a color preset backs up the current colors before saving the preset colors");
  await click(".appearance-color-restore");
  check(JSON.stringify(storedColors()) === JSON.stringify(beforeApply), "Restore undoes applying a preset");
  for (let index = 0; index < 7; index++) {
    await setBackground(`10203${index}`);
    await click(".appearance-presets__add");
  }
  check(saved().length === 8 && chips().length === 8 && plus().disabled, "Eight presets disable Plus");
  const row = plus().closest<HTMLElement>(".settings-row")!;
  check(row.scrollWidth <= row.clientWidth, "Eight color chips and Plus stay inside the row");
  row.style.width = "280px";
  check(row.scrollWidth <= row.clientWidth, "Eight color chips wrap within a narrow settings row");
  row.style.width = "";
  const firstId = saved()[0].id;
  const remove = element<HTMLButtonElement>(".appearance-preset__delete");
  await act(async () => { remove.focus(); });
  check(getComputedStyle(remove).opacity === "1" && !!remove.getAttribute("aria-label"), "Keyboard focus reveals the accessible delete icon");
  await click(".appearance-preset__delete");
  check(saved().length === 8 && remove.getAttribute("aria-label")?.includes("再点一次删除")
    && document.querySelector(".appearance-presets__confirmation")?.textContent === "再点一次删除",
    "First delete click arms a red confirmation with updated accessible text");
  const beforeConfirmApply = localStorage.getItem("fly-island-settings");
  await act(async () => chips()[0].click());
  check(localStorage.getItem("fly-island-settings") === beforeConfirmApply && saved().length === 8,
    "Clicking the chip while confirming neither applies nor deletes it");
  await act(async () => { remove.closest(".appearance-preset")!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); });
  check(!document.querySelector(".appearance-preset--confirming"), "Leaving the preset cancels delete confirmation");
  await click(".appearance-preset__delete");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 3100)); });
  check(!document.querySelector(".appearance-preset--confirming") && saved().length === 8, "Three seconds without confirmation preserves the preset");
  await click(".appearance-preset__delete");
  await click(".appearance-preset__delete");
  check(saved().length === 7 && !saved().some((preset) => preset.id === firstId) && !plus().disabled, "Deleting a preset saves the deletion and enables Plus");
  await openPage("general");
  await openPage("appearance");
  check(chips().length === 7, "Reopening Appearance reads the saved presets");
  check(localStorage.getItem("fly-island-setting-presets") === retired, "Color presets leave the retired appearance preset key untouched");
}

export async function checkAppearance(check: (condition: unknown, message: string) => void) {
    const storedSettings = () => JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}") as Partial<typeof DEFAULT_SETTINGS>;
    check(!document.querySelector(".appearance-reset"), "Reset appearance is not offered outside the appearance page");
    await openPage("appearance");
    await checkCollapsedLayout(check);
    await checkColorInputs(check);
    const colorsBeforeReset = storedColors();
    const sizeLabel = [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent === "展开后的大小");
    const sizeSlider = element<HTMLInputElement>(`#${CSS.escape(sizeLabel?.htmlFor ?? "missing")}`);
    const storedScale = () => (JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}") as { expandedScale?: number }).expandedScale;
    const previewIsland = element<HTMLElement>(".island-preview__island--expanded");
    const previewWidth = () => previewIsland.getBoundingClientRect().width;
    const originalPreviewWidth = previewWidth();
    check(sizeSlider.type === "range" && sizeSlider.min === "0.85" && sizeSlider.max === "1.2" && sizeSlider.step === "0.01" && sizeSlider.value === "1",
      "The expanded size is a slider from 0.85 to 1.2 in steps of 0.01, at 1 by default");
    localStorage.removeItem("fly-island-panel-preview");
    const setRange = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => { setRange(sizeSlider, "1.05"); });
    await act(async () => { setRange(sizeSlider, "1.12"); });
    const sizeRow = sizeSlider.closest(".settings-row") ?? document.body;
    const preview = () => JSON.parse(localStorage.getItem("fly-island-panel-preview") ?? "{}") as { mode?: string; width?: number; requestedAt?: number };
    check(storedScale() === 1.12 && preview().mode === "expanded" && sizeRow.querySelector(".settings-slider__value")?.textContent === "1.12x",
      "Dragging expanded size in the separate settings window updates the island immediately");
    check(Math.abs(previewWidth() / originalPreviewWidth - 1.12) < 0.01,
      "The drawing above the slider also follows the size in real time");
    await act(async () => { setRange(sizeSlider, "1"); });
    await act(async () => { sizeSlider.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true })); });
    check(storedScale() === 1, "A key press on the slider stores its value at once");
    check(Math.abs(previewWidth() - originalPreviewWidth) < 1, "Committing the original size clears the temporary preview");
    await act(async () => { setRange(sizeSlider, "1.2"); });
    const previewBox = previewIsland.parentElement!.getBoundingClientRect();
    const largest = previewIsland.getBoundingClientRect();
    check(largest.left >= previewBox.left && largest.right <= previewBox.right && largest.bottom <= previewBox.bottom,
      "The largest size stays fully visible inside the preview");
    await act(async () => { sizeRow.querySelector<HTMLButtonElement>(".settings-slider__reset")!.click(); });
    check(sizeSlider.value === "1" && Math.abs(previewWidth() - originalPreviewWidth) < 1,
      "Reset clears the unsaved size as well as the slider");
    const inputNamed = (name: string) => {
      const label = [...document.querySelectorAll<HTMLLabelElement>("label")].find((item) => item.textContent === name);
      return label ? document.getElementById(label.htmlFor) as HTMLInputElement | null : null;
    };
    const fontSlider = inputNamed("字号")!;
    const collapsedSample = element<HTMLElement>(".island-preview__island--collapsed");
    const expandedSample = element<HTMLElement>(".agent-page-preview__title");
    const getSize = (sample: HTMLElement) => parseFloat(getComputedStyle(sample).fontSize);
    const [originalCollapsedFont, originalExpandedFont] = [getSize(collapsedSample), getSize(expandedSample)];
    await act(async () => setRange(fontSlider, "120"));
    check(storedSettings().islandFontPercent === 120 && preview().mode === "expanded"
      && getSize(collapsedSample) > originalCollapsedFont && getSize(expandedSample) > originalExpandedFont,
      "In the separate window the font slider updates the real island and both drawings before release");
    const min = inputNamed("最短")!;
    const max = inputNamed("最长")!;
    const previewFrame = document.createElement("iframe");
    previewFrame.hidden = true;
    document.body.append(previewFrame);
    try {
      let delivered = false;
      const crossWindow = new Promise<void>((resolve) => {
        previewFrame.contentWindow!.addEventListener("storage", (event) => {
          if (event.key !== "fly-island-panel-preview") return;
          const request = JSON.parse(event.newValue ?? "{}");
          if (request.mode === "collapsedMin" && request.width === 190) {
            delivered = true;
            resolve();
          }
        });
      });
      await act(async () => setRange(min, "190"));
      const request = preview();
      const saved = storedSettings().collapsedAutoWidthMin;
      check(request.mode === "collapsedMin" && request.width === 190 && saved === 190,
        `Dragging the shortest slider saves and previews its exact width (saved ${saved}, requested ${request.mode}/${request.width})`);
      await Promise.race([crossWindow, new Promise(resolve => setTimeout(resolve, 1500))]);
      check(delivered, "Another window receives the shortest slider's exact width");
    } finally {
      previewFrame.remove();
    }
    await act(async () => setRange(max, "610"));
    check(preview().mode === "collapsedMax" && preview().width === 610, "Dragging the longest slider previews its exact width");
    const minInput = min.closest(".settings-row")!.querySelector<HTMLInputElement>("[role=spinbutton]")!;
    await type(minInput, "220");
    check(preview().mode === "collapsedMin" && preview().width === 220 && storedSettings().collapsedAutoWidthMin === 190,
      "Typing a width previews without committing");
    const typedAt = preview().requestedAt;
    await act(async () => minInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    check(storedSettings().collapsedAutoWidthMin === 220 && preview().requestedAt === typedAt,
      "Commit saves the draft without sending a duplicate preview");
    check(!commands.includes("list_installed_fonts"), "Appearance opens without enumerating local fonts");
    const fontSelect = 'button[aria-label="岛屿字体"]';
    const fontOption = (value: string) => `[role="listbox"][aria-label="岛屿字体"] [data-value="${value}"]`;
    await click(fontSelect);
    check(element(fontOption("system")).textContent === "默认字体" && element(fontOption("pixel")).textContent === "像素字体"
      && element(fontOption("local:Microsoft YaHei")).textContent === "微软雅黑", "One font selector lists system, pixel, and localized installed families");
    await click(fontOption("pixel"));
    check(storedSettings().fontFamily === "pixel" && getComputedStyle(collapsedSample).fontFamily.includes("Fusion Pixel"),
      "The pixel entry still applies the bundled font");
    await click(fontSelect);
    await click(fontOption("local:Consolas"));
    check(storedSettings().fontFamily === "local" && storedSettings().localFontFamily === "Consolas"
      && getComputedStyle(collapsedSample).fontFamily.startsWith("Consolas,")
      && getComputedStyle(expandedSample).fontFamily.startsWith("Consolas,"),
    "Selecting a family saves it and updates both island previews");
    await click(fontSelect);
    await click(fontOption("system"));
    check(!getComputedStyle(collapsedSample).fontFamily.includes("Consolas"), "Switching to the system font updates the sample");
    await click(fontSelect);
    await click(fontOption("local:Consolas"));
    check(element(fontSelect).textContent === "Consolas" && commands.filter((name) => name === "list_installed_fonts").length === 1,
      "Reopening the selector reuses the installed font list");
    const labeledChoice = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="页面按钮"] button')]
      .find((option) => option.textContent === "图标加文字")!;
    await act(async () => labeledChoice.click());
    const previewButtons = element(".agent-page-preview__dots--icon-label");
    check(labeledChoice.getAttribute("aria-pressed") === "true" && storedSettings().pageButtonStyle === "iconLabel"
      && previewButtons.dataset.pageLabelMode !== "icons"
      && previewButtons.querySelector('[data-page-button="agents"] .page-button-content__text')?.textContent === "AI Agent"
      && previewButtons.querySelector('[data-page-button="qq"] .page-button-content__text')?.textContent === "消息",
      "The third page button style saves and draws the localized labels in the appearance preview");
    const autoWidth = inputNamed("根据内容自动调整长度")!;
    check(autoWidth.checked && !inputNamed("宽度"), "The notch uses automatic width by default");
    await act(async () => autoWidth.click());
    const widthInput = inputNamed("宽度")!;
    const heightInput = inputNamed("高度")!;
    // DOMRect subtracts translated coordinates; compare at Chromium's layout precision
    // so a 0.000004px subtraction error does not look like an independent size change.
    const notchSize = () => {
      const rect = collapsedSample.getBoundingClientRect();
      return { width: Math.round(rect.width * 64) / 64, height: Math.round(rect.height * 64) / 64 };
    };
    const notchBefore = notchSize();
    await type(widthInput, "480");
    await act(async () => widthInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    const notchWider = notchSize();
    const configuredWidth = parseFloat(getComputedStyle(collapsedSample).getPropertyValue("--preview-collapsed-width"));
    const fitScale = notchWider.width / configuredWidth;
    await type(heightInput, "60");
    await act(async () => heightInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    const notchTaller = notchSize();
    check(storedSettings().collapsedWidth === 480 && storedSettings().collapsedHeight === 60 &&
      configuredWidth === 480 && notchWider.width >= notchBefore.width - 1 && Math.abs(notchWider.height - 38 * fitScale) < 1 &&
      Math.abs(notchTaller.height - 60 * fitScale) < 1 && notchTaller.width === notchWider.width,
      "Notch width and height change separately in the preview and persist");

    await click(".appearance-reset");
    check(storedSettings().opacity === 60, "The first reset click only asks for confirmation");
    await click(".appearance-reset__confirm .appearance-reset:not(.appearance-reset--danger)");
    check(storedSettings().opacity === 60 && document.querySelector(".appearance-reset"), "Cancelling keeps the appearance");
    await click(".appearance-reset");
    await click(".appearance-reset--danger");
    check(storedSettings().opacity === DEFAULT_SETTINGS.opacity, "Confirming resets the appearance");
    check(storedSettings().islandFontPercent === 100 && storedSettings().collapsedAutoWidth && storedSettings().collapsedHeight === 38 && storedSettings().collapsedWidth === 340,
      "Appearance reset restores the font and notch defaults");
    check(storedSettings().fontFamily === "system" && storedSettings().localFontFamily === "", "Appearance reset clears the custom font");

    check(storedSettings().carryOverIncompleteTodos === false, "Resetting the appearance keeps todo settings");
    check(JSON.stringify(JSON.parse(localStorage.getItem("fly-island-color-backup") ?? "null")) === JSON.stringify(colorsBeforeReset),
      "Reset appearance first backs up all three colors");
    check(element(".appearance-color-restore").getAttribute("aria-label") === "恢复上一版颜色", "A backup reveals the restore icon with its accessible name");
    const colorsAfterReset = storedColors();
    await click(".appearance-color-restore");
    check(JSON.stringify(storedColors()) === JSON.stringify(colorsBeforeReset)
      && JSON.stringify(JSON.parse(localStorage.getItem("fly-island-color-backup")!)) === JSON.stringify(colorsAfterReset),
      "Restore swaps current and backed-up colors and persists both");
    await click(".appearance-color-restore");
    check(JSON.stringify(storedColors()) === JSON.stringify(colorsAfterReset), "A second restore swaps the colors back");
    await checkColorPresets(check);
    check(document.querySelectorAll("[title]").length === 0, "No hover tooltips anywhere in Settings");

}
