import { act } from "react";
import { parseTodoSvg, todoSvgImage } from "../../src/features/todos/icons/customTodoSvg";
import template from "../../src/features/todos/icons/todo-icon-template.svg?raw";

export async function checkTodoIcons(panel: Element, check: (value: unknown, message: string) => void) {
  const saved = () => JSON.parse(localStorage.getItem("fly-island-settings")!);
  const choices = [...panel.querySelectorAll<HTMLButtonElement>(".todo-icon-settings__choices button")];
  check(choices.map((button) => button.querySelector("svg")?.dataset.todoIcon).join("") === "GHIBFN"
    && choices.every((button) => !button.textContent?.trim() && button.hasAttribute("aria-label"))
    && choices[0].getAttribute("aria-pressed") === "true", "todo icon: six notebook designs and G selected by default");
  await act(async () => choices[5].click());
  check(saved().todoIconStyle === "N" && choices[5].getAttribute("aria-pressed") === "true", "todo icon: choose and save a built-in preview");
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
