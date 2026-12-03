import { act } from "react";

export async function checkAgentVisibleRows(
  click: (selector: string) => Promise<void>,
  check: (condition: unknown, message: string) => void,
) {
  const panel = () => document.querySelector<HTMLElement>(".island__expanded")!;
  const panelHeight = () => panel().offsetHeight;
  const bottomBlank = (visibleIndex: number) => {
    const box = panel();
    const scale = box.getBoundingClientRect().height / box.offsetHeight || 1;
    const rows = [...document.querySelectorAll<HTMLElement>(".agent-sessions__list > [data-session-key]")];
    const lastVisible = rows[Math.min(visibleIndex, rows.length) - 1];
    return (box.getBoundingClientRect().bottom - lastVisible.getBoundingClientRect().bottom) / scale;
  };
  await click(".island__agent-button");
  const initialHeight = panelHeight();
  const initialList = document.querySelector<HTMLElement>(".agent-sessions__list")!;
  const initialBlank = bottomBlank(2);
  check(initialList.scrollHeight > initialList.clientHeight && initialBlank >= 0 && initialBlank <= 12,
    `Agent 页默认 2 条时后两条需滚动且底部不留大片空白（底部留白 ${initialBlank.toFixed(1)}px）`);
  await click(".island-settings-button");
  await click(".settings-sidebar__item[data-category='agents']");
  const row = [...document.querySelectorAll(".settings-row")].find((item) =>
    item.querySelector(".settings-row__title")?.textContent === "最多显示条数",
  )!;
  const rows = row.querySelector<HTMLInputElement>("[role='spinbutton']")!;
  check(rows.value === "2" && rows.getAttribute("aria-valuemax") === "5", "Agent 页默认最多显示两条，可调整到五条");
  const increase = row.querySelector<HTMLButtonElement>(".number-stepper__button:last-child")!;
  for (let value = 3; value <= 5; value += 1) {
    await act(async () => { increase.click(); });
  }
  check(increase.disabled && JSON.parse(localStorage.getItem("fly-island-settings")!).agentVisibleRows === 5,
    "Agent 页条数可保存，五条时禁用增加按钮");
  await click(".island__agent-button");
  // The tour mocks four sessions (including a folded completed row), so raising the cap from 2 to 5
  // grows tightly to all 4 actual rows without scrolling or leaving blank space at the bottom.
  const list = document.querySelector<HTMLElement>(".agent-sessions__list")!;
  const blank = bottomBlank(4);
  check(panelHeight() > initialHeight && list.scrollHeight <= list.clientHeight && blank >= 0 && blank <= 12,
    `重新打开 Agent 页时，面板贴合实际 4 个会话且不留底部空白（${initialHeight} → ${panelHeight()}px，留白 ${blank.toFixed(1)}px）`);
}
