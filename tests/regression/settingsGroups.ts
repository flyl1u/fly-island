// settings.html: each page's groups (docs/design/settings.md, 2026-11-14 regrouping, 2026-11-18 tidy-up,
// 2026-11-19 appearance: one kind of setting per group, every corner in one).
import { act } from "react";
import { MAIL_OTP_ENABLED } from "../../src/features/releaseFlags.ts";

const GROUPS: Record<string, string[]> = {
  general: ["启动与语言", "展开与收起", "快捷键", "位置", "贴边隐藏", "游戏模式", "备份与迁移", "设置窗口"],
  appearance: ["主题", "颜色", "文字", "大小", "圆角", "岛上的排列", "岛屿展示优先级", "贴边隐藏", "外观预设"],
  todos: ["任务", "番茄钟", "折叠岛屿", "任务显示", "保存路径"],
  clipboard: ["记录内容", "显示与窗口", "存储位置", "文件中转"],
};

/** Row titles of the group with this title. */
const rowsOf = (panel: HTMLElement, title: string) => {
  const group = [...panel.querySelectorAll<HTMLElement>(".settings-group")].find((item) => item.querySelector(".settings-group__title")?.textContent === title);
  return [...group?.querySelectorAll<HTMLElement>(".settings-row") ?? []];
};
const titles = (rows: HTMLElement[]) => rows.map((row) => row.querySelector(".settings-row__title")?.textContent ?? "");

export async function checkGroups(category: string, panel: HTMLElement, check: (condition: unknown, message: string) => void) {
  if (category === "music") {
    const waveRow = [...panel.querySelectorAll<HTMLElement>(".settings-row")].find((row) =>
      row.querySelector(".settings-row__title")?.textContent === "仅有播放器时显示波形");
    const waveSwitch = waveRow?.querySelector<HTMLInputElement>("input[role='switch']");
    check(waveSwitch?.checked === false && waveRow?.classList.contains("settings-row--indent"),
      "Music: the optional waveform switch appears under the module switch and defaults off");
    await act(async () => waveSwitch!.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).musicWaveformPlayingOnly === true
      && JSON.parse(localStorage.getItem("fly-island-panel-preview")!).mode === "collapsed",
      "Music: waveform visibility is saved and requests a real collapsed preview");
    await act(async () => waveSwitch!.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).musicWaveformPlayingOnly === false,
      "Music: the always-visible waveform preference can be restored");

    const colors = rowsOf(panel, "颜色");
    const hex = () => colors[0]?.querySelector<HTMLButtonElement>(".settings-color__hex-button");
    const initial = hex()?.textContent;
    check(titles(colors).join() === "歌词颜色,已填充颜色,未填充颜色,波形颜色"
      && colors.every((item) => /^#[0-9A-F]{6}$/.test(item.querySelector(".settings-color__hex-button")?.textContent ?? ""))
      && panel.querySelectorAll(".settings-color__hex-button").length === 4, "Music: all color controls are together and show current hex values");
    const [topLeft, topRight, bottomLeft, bottomRight] = colors.map((row) => row.getBoundingClientRect());
    check(topLeft.x < topRight.x && topLeft.x === bottomLeft.x && topRight.x === bottomRight.x
      && topLeft.y === topRight.y && bottomLeft.y === bottomRight.y && topLeft.y < bottomLeft.y,
    "Music: the colors form a two-by-two grid");
    await act(async () => hex()!.click());
    const input = colors[0].querySelector<HTMLInputElement>(".settings-color__hex-input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(input, "#41B8AA");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    check(hex()?.textContent === "#41B8AA" && JSON.parse(localStorage.getItem("fly-island-settings")!).lyricTextColor === "#41B8AA"
      && JSON.parse(localStorage.getItem("fly-island-panel-preview")!).mode === "lyrics", "Music: a new hex is saved and previews on the island");
    await act(async () => colors[0].querySelector<HTMLButtonElement>(".settings-color-row > button")!.click());
    check(hex()?.textContent === initial && JSON.parse(localStorage.getItem("fly-island-settings")!).lyricTextColor === "",
      "Music: reset restores the theme color and its displayed hex");

    const row = rowsOf(panel, "歌词").find((item) => item.querySelector(".settings-row__title")?.textContent === "收起态附加歌词");
    const toggle = row?.querySelector<HTMLInputElement>("input[role='switch']");
    check(toggle && !toggle.checked, "Music: translated collapsed lyrics are opt-in");
    await act(async () => toggle!.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).collapsedAdditionalLyrics === true, "Music: additional collapsed lyrics preference is saved");
    await act(async () => toggle!.click());
    const lyricRows = () => rowsOf(panel, "歌词");
    const lx = lyricRows().find(item => item.querySelector(".settings-row__title")?.textContent === "读取 LX Music 本机歌词")
      ?.querySelector<HTMLInputElement>("input[role='switch']");
    const port = () => lyricRows().find(item => item.querySelector(".settings-row__title")?.textContent === "LX Music 本地接口端口");
    check(lx && !lx.checked && !port(), "Music: LX loopback access is off and its port hidden by default");
    await act(async () => lx!.click());
    check(port()?.classList.contains("settings-row--indent") && JSON.parse(localStorage.getItem("fly-island-settings")!).lyricsLxEnabled === true,
      "Music: opting in saves LX access and exposes its port");
    await act(async () => lx!.click());
  }
  if (category === "appearance") {
    const translation = rowsOf(panel, "岛上的排列").find(item => item.querySelector(".settings-row__title")?.textContent === "收起态附加歌词")
      ?.querySelector<HTMLInputElement>("input[role='switch']");
    check(translation && !translation.checked, "Layout: the lyrics translation has its own visibility control");
    await act(async () => translation!.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).collapsedAdditionalLyrics === true, "Layout: toggle updates the shared translation preference");
    await act(async () => translation!.click());
  }
  if (category === "messages") {
    const row = [...panel.querySelectorAll<HTMLElement>(".settings-row")].find(row => row.querySelector(".settings-row__title")?.textContent === "自动复制验证码");
    const toggle = row?.querySelector<HTMLInputElement>("input[role='switch']");
    if (MAIL_OTP_ENABLED) {
      check(toggle?.checked, "Mail: verification codes are copied by default");
      await act(async () => toggle!.click());
      check(JSON.parse(localStorage.getItem("fly-island-settings")!).autoCopyOtp === false, "Mail: turning automatic code copying off is saved");
      await act(async () => toggle!.click());
    } else {
      check(!row, "Mail: verification-code settings are hidden without changing saved preferences");
    }
  }
  const expected = GROUPS[category];
  if (!expected) return;
  const shown = [...panel.querySelectorAll<HTMLElement>(".settings-group__title")].map((title) => title.textContent);
  check(shown.join("|") === expected.join("|"), `${category}: groups in order (${shown.join(" / ")})`);
  if (category === "general") {
    const expandRows = rowsOf(panel, "展开与收起");
    check(titles(expandRows).join() === "展开方式,展开后自动收起,在顶栏滚动切换页面", "General: opening and header wheel navigation share a group");
    check(expandRows[2]?.querySelector<HTMLInputElement>("input[role='switch']")?.checked === false, "General: plain wheel navigation is opt-in");
    const game = () => rowsOf(panel, "游戏模式");
    check(titles(game()).join() === "全屏时免打扰,仍显示通知", "General: game mode has its own group, its notifications indented under it");
    check(game()[1]?.classList.contains("settings-row--indent"), "General: game-mode notifications hang indented under game mode");
    const quiet = game()[0].querySelector<HTMLInputElement>("[role='switch']")!;
    await act(async () => quiet.click());
    check(game().length === 1, "General: game-mode notifications hide while game mode is off");
    await act(async () => quiet.click());
    check(titles(rowsOf(panel, "贴边隐藏")).join().endsWith("待办计时时不贴边,浏览器打开时自动贴边"), "General: browser tuck is off by default and its dwell rows are hidden");
    const browserSwitch = rowsOf(panel, "贴边隐藏")[6].querySelector<HTMLInputElement>("[role='switch']")!;
    check(!browserSwitch.checked, "General: browser auto-tuck defaults off");
    await act(async () => browserSwitch.click());
    const tuck = rowsOf(panel, "贴边隐藏");
    check(titles(tuck).join() === "永远不自动贴边,闲置时贴边隐藏,收起后贴边,Agent 运行时不贴边,播放音乐时不贴边,待办计时时不贴边,浏览器打开时自动贴边,鼠标停留后展开,点击贴边岛屿展开,鼠标移开后贴边"
      && !tuck[1]?.classList.contains("settings-row--indent")
      && tuck.slice(2, 6).every((row) => row.classList.contains("settings-row--indent"))
      && !tuck[6]?.classList.contains("settings-row--indent")
      && tuck.slice(7).every((row) => row.classList.contains("settings-row--indent")), "General: never-tuck, idle tuck with its keep-visible rows, then browser tuck with its dwell, click-to-open and leave-to-tuck");
    const slider = tuck[7].querySelector<HTMLInputElement>("input[type='range']")!;
    const number = tuck[7].querySelector<HTMLInputElement>("[role='spinbutton']")!;
    check(slider.min === "0" && slider.max === "10" && slider.step === "0.01"
      && slider.value === "0.65" && number.value === "0.65"
      && tuck[7].querySelectorAll(".number-stepper__button").length === 2,
      "General: browser dwell slider and number stepper both show 0.65 s at hundredth-second precision");
    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => number.focus());
    await act(async () => { setInput.call(number, "3.47"); number.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => number.blur());
    const savedDelay = JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckDelaySeconds;
    check(number.value === "3.47", `General: typed dwell is committed to the number field (${number.value})`);
    check(slider.value === "3.47", `General: typed dwell updates the slider (${slider.value})`);
    check(savedDelay === 3.47, `General: typed dwell is saved (${savedDelay})`);
    const reset = tuck[7].querySelector<HTMLButtonElement>(".settings-slider__reset")!;
    await act(async () => reset.click());
    check(slider.value === "0.65" && number.value === "0.65"
      && JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckDelaySeconds === 0.65,
      "General: browser dwell reset saves exactly 0.65 s");
    const clickToOpen = tuck[8].querySelector<HTMLInputElement>("[role='switch']")!;
    await act(async () => clickToOpen.click());
    check(slider.disabled && number.disabled
      && JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckClickToOpen === true,
      "General: click-to-open saves on and disables the dwell controls");
    await act(async () => clickToOpen.click());
    const collapseOnLeave = tuck[9].querySelector<HTMLInputElement>("[role='switch']")!;
    check(collapseOnLeave.checked, "General: browser expanded-panel auto-tuck defaults on to preserve existing behavior");
    const dwellBeforeToggle = JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckDelaySeconds;
    await act(async () => collapseOnLeave.click());
    check(!collapseOnLeave.checked
      && JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckCollapseOnLeave === false
      && JSON.parse(localStorage.getItem("fly-island-settings")!).browserAutoTuckDelaySeconds === dwellBeforeToggle,
      "General: browser expanded-panel auto-tuck can be switched off and is saved");
    await act(async () => collapseOnLeave.click());
    const position = rowsOf(panel, "位置");
    check(titles(position).join() === "回到默认位置,锁定小岛位置,展开时按住 Ctrl 拖动", "General: Ctrl dragging is grouped with position controls");
    const ctrlDrag = position[2].querySelector<HTMLInputElement>("input[role='switch']")!;
    check(ctrlDrag.checked, "General: expanded Ctrl drag defaults on");
    await act(async () => ctrlDrag.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).expandedCtrlDrag === false, "General: turning expanded Ctrl drag off is saved");
    await act(async () => ctrlDrag.click());
    check(titles(rowsOf(panel, "设置窗口")).join() === "旧版设置图标", "General: the classic settings icons toggle lives in its own group at the end");
  } else if (category === "todos") {
    const taskRows = rowsOf(panel, "任务");
    check(titles(taskRows).join() === "计划待办提醒,自动将未完成任务写入下一天,拖动调整顺序,一次显示几条", "Todos: the list options and scheduled reminders share a group");
    const toggle = taskRows[0]?.querySelector<HTMLInputElement>("input[role='switch']");
    check(toggle?.checked === false, "Todos: scheduled reminders are opt-in");
    await act(async () => toggle!.click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).scheduledTodoReminders === true, "Todos: opt-in is saved");
    await act(async () => toggle!.click());
    check(titles(rowsOf(panel, "番茄钟")).join() === "启用番茄钟", "Todos: the focus timer has its own group (reminders hidden while it is off)");
  } else if (category === "clipboard") {
    check(titles(rowsOf(panel, "记录内容")).join() === "记录图片,最多保存几条", "Clipboard: what is recorded comes first");
    check(titles(rowsOf(panel, "显示与窗口"))[0] === "一次显示几条", "Clipboard: how the list shows is its own group");
  } else {
    check(titles(rowsOf(panel, "主题")).join() === "配色,质感,不透明度", "Appearance: the theme holds scheme, material and opacity");
    check(titles(rowsOf(panel, "文字")).join() === "字体,字号", "Appearance: the text group holds the font and its size");
    // The island shape row joins the front of the corners group once the capsule ships (islandShape.ts).
    check(titles(rowsOf(panel, "圆角")).join() === "展开圆角,收起圆角,圆角形状,贴边圆角", "Appearance: every corner setting is in one group");
    check(titles(rowsOf(panel, "岛上的排列")).includes("页面按钮"), "Appearance: page buttons sit with the island's arrangement");
    const layoutSlots = () => [...panel.querySelectorAll<HTMLElement>(".collapsed-layout [data-slot]")].map((slot) => slot.dataset.slot);
    const originalAgentIndex = layoutSlots().indexOf("agents");
    const settingsBefore = localStorage.getItem("fly-island-settings")!;
    const syncSettings = (value: string) => act(async () => {
      localStorage.setItem("fly-island-settings", value);
      window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings", newValue: value }));
    });
    await syncSettings(JSON.stringify({ ...JSON.parse(settingsBefore), agentStatusEnabled: false }));
    check(!layoutSlots().includes("agents"), "Appearance: disabling AI sessions removes its layout preview slot");
    await syncSettings(settingsBefore);
    check(originalAgentIndex >= 0 && layoutSlots().indexOf("agents") === originalAgentIndex, "Appearance: re-enabling AI sessions restores its saved layout position");
    const size = () => rowsOf(panel, "大小");
    check(titles(size()).join() === "收起时的大小,展开后的大小,根据内容自动调整长度,最短,最长,高度,两侧留白", "Appearance: every size is in one group; manual width hidden while automatic");
    const auto = size()[2].querySelector<HTMLInputElement>("[role='switch']")!;
    await act(async () => auto.click());
    const width = size().find((row) => row.querySelector(".settings-row__title")?.textContent === "宽度");
    check(width?.classList.contains("settings-row--indent"), "Appearance: the manual width hangs indented under automatic width");
    await act(async () => auto.click());
    const tuck = () => rowsOf(panel, "贴边隐藏");
    const looks = () => [...panel.querySelectorAll<HTMLButtonElement>("[role='group'][aria-label='贴边样式'] button")];
    check(titles(tuck()).join() === "贴边样式" && looks().map((button) => button.textContent).join() === "露边,细线,隐藏" && looks()[1].getAttribute("aria-pressed") === "true",
      "Appearance: the tucked look has its own group, edge, line and hidden, line by default");
    localStorage.removeItem("fly-island-panel-preview");
    await act(async () => looks()[1].click());
    check(JSON.parse(localStorage.getItem("fly-island-settings")!).tuckStyle === "line"
      && JSON.parse(localStorage.getItem("fly-island-panel-preview")!).mode === "tucked", "Choosing even the current tucked look saves it and shows the island tucked");
    await act(async () => looks()[0].click());
    check(titles(tuck()).join() === "贴边样式,露出高度" && tuck()[1].classList.contains("settings-row--indent"), "Appearance: the edge look reveals its height, indented");
    await act(async () => looks()[1].click());
  }
}
