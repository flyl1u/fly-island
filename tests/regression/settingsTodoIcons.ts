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
  const upload = async (source: string) => {
    const files = new DataTransfer();
    files.items.add(new File([source], "notebook.svg", { type: "image/svg+xml" }));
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
  const custom = panel.querySelector<HTMLButtonElement>(".todo-icon-settings__option--custom")!;
  const preview = custom.querySelector("img");
  await preview?.decode();
  check(saved().todoIconStyle === "custom" && saved().customTodoIconSvg === template
    && custom.getAttribute("aria-pressed") === "true" && preview?.naturalWidth,
    "todo icon: a valid upload saves and renders in the custom preview");
  await act(async () => choices[0].click());
  await act(async () => custom.click());
  check(saved().todoIconStyle === "custom" && saved().customTodoIconSvg === template,
    "todo icon: switching styles keeps the uploaded SVG available");
  const loaded = loadSettings();
  check(loaded.todoIconStyle === "custom" && loaded.customTodoIconSvg === template,
    "todo icon: reopening the app's settings reads the original SVG without its source file");
  const deleteButton = () => [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__actions button")]
    .find((button) => button.textContent === "删除 SVG");
  check(deleteButton() && !custom.closest(".settings-row")?.querySelector(".settings-row__description"),
    "todo icon: a saved custom icon can be deleted and the storage notice is gone");
  const chooseDelete = async (label: string) => {
    await act(async () => deleteButton()!.click());
    const action = [...panel.querySelectorAll<HTMLButtonElement>(".settings-dialog[open] button")].find((button) => button.textContent === label)!;
    await act(async () => action.click());
  };
  await chooseDelete("取消");
  check(saved().customTodoIconSvg === template && saved().todoIconStyle === "custom", "todo icon: cancelling keeps the uploaded icon");
  await chooseDelete("删除");
  check(!deleteButton() && !panel.querySelector(".todo-icon-settings__option--custom")
    && loadSettings().customTodoIconSvg === "" && saved().todoIconStyle === "G",
    "todo icon: deleting the active SVG removes it from storage and restores the default");
  await upload(template);
  await act(async () => choices[5].click());
  await chooseDelete("删除");
  check(saved().customTodoIconSvg === "" && saved().todoIconStyle === "N" && choices[5].getAttribute("aria-pressed") === "true",
    "todo icon: deleting an inactive SVG keeps the chosen built-in style");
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
