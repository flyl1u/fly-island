import { act } from "react";
import { commands, setMockWorkbuddy } from "./settingsMocks";

export async function checkQuotaSettings(check: (condition: unknown, message: string) => void, openPage: (category: string) => Promise<void>) {
  await openPage("agents");
  const cards = () => [...document.querySelectorAll<HTMLElement>(".agent-tool-card")];
  const openCards = async () => {
    for (const card of cards()) {
      if (card.dataset.agentToolExpanded === "false") await act(async () => card.querySelector<HTMLButtonElement>(".agent-tool-card__disclosure")?.click());
    }
  };
  await openCards();
  const inputs = [...document.querySelectorAll<HTMLInputElement>(".agent-tool-card [data-settings-row='quota'] input[role=switch]")];
  check(inputs.length === 4 && inputs.every((input) => input.checked) &&
    cards().map((card) => card.dataset.settingsAnchor).join() === "builtin:claudeCode,builtin:codex,builtin:dsh,builtin:workbuddy",
  "The four built-ins each offer their original quota selection, all selected by default");
  for (const input of inputs) await act(async () => input.click());
  const settings = JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}");
  // Kimi Code, Z Code and Antigravity have no box until installed; their saved choice is left as it was.
  check(settings.agentQuotaSources.every((source: string) => source === "kimiCode" || source === "zcode" || source === "antigravity" || source === "relay") && settings.agentShowDsh === true,
    "Clearing all rings persists independently of DSH sessions");

  // WorkBuddy's sign-in belongs to its card and is only visible while the source is on.
  const signInStatus = () => document.querySelector(".workbuddy-sign-in__status");
  const button = (label: string) => [...(signInStatus()?.closest(".settings-row")?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
    .find((item) => item.textContent === label);
  const status = () => signInStatus()?.textContent;
  check(status() === "未登录 WorkBuddy" && button("去登录"), `The WorkBuddy source shows it is not signed in (${status()})`);
  await act(async () => button("去登录")?.click());
  check(commands.includes("open_workbuddy_login"), "Sign in opens WorkBuddy's sign-in window");
  const connected = { status: "connected", usage: { remaining: 50, total: 500, updatedAt: Date.now() } } as const;
  await act(async () => setMockWorkbuddy(connected));
  await act(async () => setMockWorkbuddy({ status: "unavailable" }));
  check(button("重试") && !button("去登录") && !status()?.includes("已过期"),
    `A transient WorkBuddy failure offers Retry (${status()})`);
  await act(async () => button("重试")?.click());
  check(status() === "已登录 WorkBuddy" && button("退出登录"), "Retry recovers the WorkBuddy credits");
  await act(async () => setMockWorkbuddy({ status: "loginRequired" }));
  check(status()?.includes("已过期") && button("去登录"), `A confirmed WorkBuddy expiry offers to sign in again (${status()})`);
  await act(async () => setMockWorkbuddy(connected));
  await act(async () => button("退出登录")?.click());
  check(button("去登录") && !button("退出登录"), "Signing out returns WorkBuddy to signed out");
  const source = document.querySelector<HTMLElement>("[data-settings-anchor='builtin:workbuddy']")!;
  const toggle = source.querySelector<HTMLInputElement>(".agent-tool-card__switch input")!;
  await act(async () => toggle.click());
  check(!document.querySelector(".workbuddy-sign-in__status") && JSON.parse(localStorage.getItem("fly-island-settings")!).agentShowWorkbuddy === false,
    "Switching the WorkBuddy source off hides its sign-in and saves the choice");
  await act(async () => source.querySelector<HTMLButtonElement>(".agent-tool-card__disclosure")?.click());
  check(source.dataset.agentToolExpanded === "false" && !source.querySelector(".agent-tool-card__body"), "An off card cannot be expanded");
  await act(async () => toggle.click());

  // The Agent page's order and headings (once a menu in the island header) save from here.
  const choice = (title: string, label: string) => [...document.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${title}"] button`)]
    .find((item) => item.textContent === label);
  await act(async () => choice("排序", "状态优先")?.click());
  await act(async () => choice("分组", "按项目")?.click());
  const arranged = JSON.parse(localStorage.getItem("fly-island-settings")!);
  check(arranged.agentSessionSort === "status" && arranged.agentSessionGroup === "project" && choice("排序", "状态优先")?.getAttribute("aria-pressed") === "true",
    "The session list's sort and grouping save from Settings");
  await act(async () => choice("排序", "最近活动")?.click());
  await act(async () => choice("分组", "按电脑")?.click());

  await openPage("general");
  await openPage("agents");
  check(!document.querySelector(".workbuddy-sign-in__status") && cards().every((card) => card.dataset.agentToolExpanded === "false"),
    "Reopening the page collapses healthy cards and keeps sign-in inside WorkBuddy");
  await openCards();
  const revisited = [...document.querySelectorAll<HTMLInputElement>(".agent-tool-card [data-settings-row='quota'] input[role=switch]")];
  check(revisited.every((input) => !input.checked), "The empty ring selection survives reopening Settings");
  for (const input of revisited) await act(async () => input.click());
}
