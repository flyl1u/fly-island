import { act } from "react";
import { parseTodoSvg, todoSvgImage } from "../../src/features/todos/icons/customTodoSvg";
import template from "../../src/features/todos/icons/todo-icon-template.svg?raw";
import { loadSettings } from "../../src/features/appearance/storage";
import { commands, todoIconTemplate } from "./settingsMocks";

export async function checkTodoIcons(panel: Element, check: (value: unknown, message: string) => void) {
  const saved = () => JSON.parse(localStorage.getItem("fly-island-settings")!);
  const choices = [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__choices button")];
  check(choices.map((button) => button.querySelector("svg")?.dataset.todoIcon).join("") === "GHIBFN"
    && choices.every((button) => !button.textContent?.trim() && button.hasAttribute("aria-label"))
    && choices[0].getAttribute("aria-pressed") === "true", "todo icon: six notebook designs and G selected by default");
  await act(async () => choices[5].click());
  check(saved().todoIconStyle === "N" && choices[5].getAttribute("aria-pressed") === "true", "todo icon: choose and save a built-in preview");
  check(JSON.parse(localStorage.getItem("fly-island-panel-preview") ?? "{}").mode === "todoIcon",
    "todo icon: selecting a style asks the real island to preview it");
  check([choices[0], choices[3]].every((choice) => choice.querySelector("[data-todo-mark]")!.getBoundingClientRect().height > 10),
    "todo icon: the first and fourth marks are large enough at preview size");
  const download = [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__actions button")]
    .find((button) => button.textContent === "下载模板")!;
  await act(async () => download.click());
  check(commands.includes("save_todo_icon_template") && !panel.querySelector(".todo-icon-settings__saved"),
    "todo icon: download opens the native save picker and cancellation leaves no success message");
  todoIconTemplate.location = "D:\\Chosen\\my-todo.svg";
  await act(async () => download.click());
  check(panel.querySelector(".todo-icon-settings__saved")?.textContent?.includes(todoIconTemplate.location),
    "todo icon: the chosen save location is displayed after saving");
  todoIconTemplate.location = null;
  const input = panel.querySelector<HTMLInputElement>('input[type=file][accept^=".svg"]')!;
  const upload = async (source: string | string[]) => {
    const files = new DataTransfer();
    for (const [index, item] of [source].flat().entries()) files.items.add(new File([item], `notebook-${index}.svg`, { type: "image/svg+xml" }));
    await act(async () => {
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  };
  await upload(template.replace("data-todo-count", "data-example"));
  check(panel.querySelector(".todo-icon-settings__error") && saved().todoIconStyle === "N",
    "todo icon: missing marker produces an error and keeps the current selection");
  await upload(template);
  const customs = () => [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__option--custom")];
  const preview = customs()[0]?.querySelector("img");
  await preview?.decode();
  check(saved().todoIconStyle === "custom" && saved().customTodoIconSvg === template && saved().customTodoIconSvgs.length === 1
    && customs()[0].getAttribute("aria-pressed") === "true" && preview?.naturalWidth,
    "todo icon: a valid upload saves and renders in the custom preview");
  const second = template.replace('fill="#69321e"', 'fill="#1e4469"');
  check(second !== template, "todo icon: test variant differs from the template");
  await upload([second, template]);
  check(customs().length === 2 && saved().customTodoIconSvgs[0] === second && saved().customTodoIconSvg === template,
    "todo icon: several SVGs can be uploaded at once, kept side by side without duplicates");
  await act(async () => choices[0].click());
  await act(async () => customs()[0].click());
  check(saved().todoIconStyle === "custom" && saved().customTodoIconSvg === second && customs()[0].getAttribute("aria-pressed") === "true"
    && customs()[1].getAttribute("aria-pressed") === "false",
    "todo icon: clicking a saved custom icon switches to it");
  const loaded = loadSettings();
  check(loaded.todoIconStyle === "custom" && loaded.customTodoIconSvg === second && loaded.customTodoIconSvgs.length === 2,
    "todo icon: reopening the app's settings reads every uploaded SVG without its source file");
  const removeButtons = () => [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__remove")];
  check(removeButtons().length === 2, "todo icon: every custom icon has its own delete button");
  const chooseDelete = async (index: number, label: string) => {
    await act(async () => removeButtons()[index].click());
    const action = [...panel.querySelectorAll<HTMLButtonElement>(".settings-dialog[open] button")].find((button) => button.textContent === label)!;
    await act(async () => action.click());
  };
  await chooseDelete(1, "取消");
  check(saved().customTodoIconSvgs.length === 2, "todo icon: cancelling keeps the uploaded icon");
  await chooseDelete(1, "删除");
  check(customs().length === 1 && saved().customTodoIconSvgs[0] === second && saved().customTodoIconSvg === second && saved().todoIconStyle === "custom",
    "todo icon: deleting an inactive custom icon keeps the one in use");
  await chooseDelete(0, "删除");
  check(!customs().length && loadSettings().customTodoIconSvgs.length === 0 && saved().customTodoIconSvg === "" && saved().todoIconStyle === "G",
    "todo icon: deleting the active SVG removes it from storage and restores the default");
  await upload(template);
  await act(async () => choices[5].click());
  await chooseDelete(0, "删除");
  check(saved().customTodoIconSvgs.length === 0 && saved().todoIconStyle === "N" && choices[5].getAttribute("aria-pressed") === "true",
    "todo icon: deleting the last SVG while a built-in style is chosen keeps that style");
  check(panel.scrollWidth <= panel.clientWidth, "todo icon: selections and upload fit the narrow window");

  const badges = [0, 17, 103].map((n) => {
    const data = todoSvgImage(parseTodoSvg(template), n);
    return decodeURIComponent(data?.slice("data:image/svg+xml,".length) ?? "");
  });
  check(badges.every((svg, i) => svg.includes(`>${["✓", "17", "99+"][i]}</text>`)), "todo icon: the SVG marker renders a check, exact count or 99+");
  for (const insert of ['<script/>', '<image href="https://example.invalid/icon"/>', '<path onclick=""/>',
    '<path fill="url(https://example.invalid/palette)"/>', '<text data-todo-count="true">2</text>']) {
    check(!parseTodoSvg(template.replace("</svg>", `${insert}</svg>`)), `todo icon: rejects ${insert}`);
  }
}
