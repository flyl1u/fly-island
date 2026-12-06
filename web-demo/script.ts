// What the demo does on each page, in order. Each segment first brings up its page the way a person
// would (open the island, click the page's button), so the tour can resume from any segment after
// the visitor has been clicking around.
import type { IslandPage } from "../src/windows/island/types";
import { OFFICE_SOURCES, type OfficeSource } from "../src/features/messages/messagePreview";
import type { Actor } from "./actor";
import type { DemoContent } from "./demoData";

export const PAGE_BUTTONS: Record<IslandPage, string> = {
  todo: ".dot-button--todo",
  music: ".dot-button--music",
  clipboard: ".dot-button--clipboard",
  shelf: ".dot-button--shelf",
  // A page button since messages joined the page row; the header button before that.
  qq: ".dot-button--messages, .island-message-button",
  // A page capsule since the translate button became one; the header button before that.
  translation: ".dot-button--translation, .island-translate-button",
  agents: ".island__agent-button",
  battery: ".dot-button--battery",
  offWorkCountdown: ".dot-button--offWorkCountdown",
  // The weather page has no page button: the weather on the collapsed island opens it.
  forecast: ".island__weather-button",
  history: ".dot-button--history",
  settings: ".island-settings-button",
};

export type RemindOffice = (source: OfficeSource) => Promise<void>;
export type Segment = { page: IslandPage; run: (actor: Actor, data: DemoContent, remindOffice: RemindOffice) => Promise<void> };

const island = () => document.querySelector(".island");
const isExpanded = () => Boolean(island()?.classList.contains("island--expanded"));
export const isOn = (page: IslandPage) => isExpanded() && Boolean(island()?.classList.contains(`island--${page}`));

/** Opens the island on `page` by clicking, as a person would. */
export async function enter(actor: Actor, page: IslandPage) {
  if (!isExpanded()) {
    await actor.click(".island__open-button");
    await actor.wait(500);
  }
  if (!isOn(page)) {
    await actor.click(PAGE_BUTTONS[page]);
    await actor.wait(450);
  }
}

const todoRow = (title: string) =>
  [...document.querySelectorAll<HTMLElement>(".todo-item, [role='listitem']")].find((row) => row.querySelector(".todo-title")?.textContent === title);

export const segments: Segment[] = [
  {
    page: "agents",
    async run(actor) {
      await enter(actor, "agents");
      await actor.rest();
      await actor.wait(1800);
      await actor.hover(".agent-quota__agent--claudeCode .quota-rings__target", 1800);
      await actor.wait(500);
    },
  },
  {
    page: "qq",
    async run(actor, _data, remindOffice) {
      await enter(actor, "qq");
      await actor.click('.message-sources [data-message-source="wechat"]');
      await actor.wait(1900);
      for (const source of OFFICE_SOURCES) {
        await actor.click(`.message-sources [data-message-source="${source}"]`);
        await remindOffice(source);
        await actor.wait(900);
        await actor.click(".qq-panel__toolbar > button");
        await actor.wait(450);
        await remindOffice(source);
        await actor.wait(850);
      }
      await actor.click('.message-sources [data-message-source="qq"]');
      await actor.wait(1300);
      await actor.click('.message-sources [data-message-source="qqMail"]');
      await actor.wait(550);
      if (await actor.click(".qq-mail-item button")) {
        await actor.rest();
        await actor.wait(2100);
        await actor.click(".qq-mail-back");
        await actor.wait(500);
      }
    },
  },
  {
    page: "music",
    async run(actor) {
      await enter(actor, "music");
      await actor.rest();
      await actor.wait(1750);
      await actor.click(".music-control-button--primary");
      await actor.wait(850);
      await actor.click(".music-control-button--primary");
      await actor.rest();
      await actor.wait(1500);
    },
  },
  {
    page: "shelf",
    async run(actor) {
      await enter(actor, "shelf");
      await actor.rest();
      await actor.wait(1600);
      await actor.hover('[data-shelf-id="f0"] .shelf-item__main', 1150);
    },
  },
  {
    page: "todo",
    async run(actor, data) {
      await enter(actor, "todo");
      // A later round: take the task off the list again first, so the list stays the same length.
      const old = todoRow(data.tour.todo);
      if (old) {
        await actor.click(() => todoRow(data.tour.todo)?.querySelector(".todo-delete"));
        if (todoRow(data.tour.todo)) await actor.click(() => todoRow(data.tour.todo)?.querySelector(".todo-delete"));
        await actor.wait(350);
      }
      await actor.type(".todo-form input", data.tour.todo);
      await actor.key(".todo-form input", "Enter");
      await actor.wait(650);
      // Starting a task tucks the island away with the task shown on it.
      await actor.click(() => todoRow(data.tour.todo)?.querySelector(".todo-start"));
      await actor.wait(350);
      await actor.rest();
      await actor.wait(1700);
    },
  },
  {
    page: "clipboard",
    async run(actor, data) {
      await enter(actor, "clipboard");
      await actor.wait(1400);
      await actor.type(".clipboard-search input", data.tour.search);
      await actor.wait(800);
      if (document.querySelector(".clipboard-favorite-button:not(.clipboard-favorite-button--active)")) {
        await actor.click(".clipboard-favorite-button:not(.clipboard-favorite-button--active)");
        await actor.wait(500);
      }
      await actor.click(".clipboard-item .clipboard-copy-button");
      await actor.wait(1050);
      await actor.click(".clipboard-search button");
    },
  },
  {
    page: "translation",
    async run(actor, data) {
      await enter(actor, "translation");
      await actor.type(".island__content textarea", data.tour.translate);
      await actor.key(".island__content textarea", "Enter");
      await actor.rest();
      await actor.wait(2400);
      // The middle of the top bar tucks the island away, as on the desktop.
      await actor.click(".island__collapse-target");
      await actor.rest();
      await actor.wait(1800);
    },
  },
];

/** The segment to continue with after the visitor has been looking at `page`. */
export function segmentAfter(page: IslandPage | null) {
  const index = segments.findIndex((segment) => segment.page === page);
  return index === -1 ? 0 : (index + 1) % segments.length;
}
