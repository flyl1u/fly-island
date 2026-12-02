import { act } from "react";

export async function checkAgentVisibleRows(
  click: (selector: string) => Promise<void>,
  check: (condition: unknown, message: string) => void,
) {
  const panelHeight = () => document.querySelector<HTMLElement>(".island__expanded")!.offsetHeight;
  await click(".island__agent-button");
  const initialHeight = panelHeight();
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
  // The tour mocks four sessions, so raising the cap from 2 to 5 grows by 2 rows and shrinks past 4.
  check(panelHeight() >= initialHeight + 2 * 80 && panelHeight() < initialHeight + 3 * 80,
    "重新打开 Agent 页时，面板按实际 4 个会话收缩高度而不留第 5 行空白");
}
