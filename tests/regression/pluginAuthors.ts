import { act } from "react";
import { NATIVE_PLUGINS } from "../../src/features/plugins/native/catalog";
import { githubAvatarUrl, loadAuthorAvatar } from "../../src/features/plugins/authorAvatarCache";

/** Keep the visual fallback test independent of network speed and availability. */
export function mockPluginAuthorAvatars() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("https://avatars.githubusercontent.com/")) return originalFetch(input, options);
    return new Response(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="10"/></svg>'], { type: "image/svg+xml" }));
  };
}

/** Card name key → the GitHub logins its authors link to, in the order they must show. */
const CONTRIBUTED: Readonly<Record<string, readonly string[]>> = {
  telegram: ["baiyu0111"],
  codebuddy: ["yiumanlenong", "flyl1u"],
  antigravity: ["qorixkk", "flyl1u"],
  calendarMarks: ["gyl-coding", "yiumanlenong", "flyl1u"],
  battery: ["QXiaoLingShang", "flyl1u"],
  relay: ["yiumanlenong", "flyl1u"],
  centeredClock: ["SeanWang114514"],
  appleMusicLyrics: ["YTC0408"],
  screenshot: ["Philipfanw", "lingwateryang", "flyl1u"],
  "window-topmost": ["Philipfanw"],
  offWorkCountdown: ["yiumanlenong", "Miruku-H"],
  externalStorage: ["ChenWooong"],
  quickLinks: ["ChenWooong"],
  minimax: ["YTC0408", "flyl1u"],
  "doubao-sessions": ["Xiaoye450", "flyl1u"],
  "device-battery": ["Anobod1119", "SeanWang114514", "flyl1u"],
  "eye-care": ["zloghs"],
  "wireless-battery": ["zloghs"],
};

/**
 * Each card's authors: only the people who actually wrote or contributed to the plugin, linked to
 * GitHub, with their avatars and the initial-letter fallback. The error is dispatched here, so no
 * network is involved.
 */
export async function checkPluginAuthors(
  cards: HTMLElement[],
  items: Readonly<Record<string, { name: string }>>,
  listLabel: string,
  check: (condition: unknown, message: string) => void,
) {
  const clockAuthors = NATIVE_PLUGINS.find((plugin) => plugin.id === "centeredClock")?.authors;
  check(clockAuthors?.length === 1 && clockAuthors[0].name === "SeanWang114514"
    && clockAuthors[0].url === "https://github.com/SeanWang114514", "The delisted Centered Clock credits only SeanWang114514");

  const idByName = new Map(Object.entries(items).map(([id, item]) => [item.name, id]));
  const wrong = cards.filter((card) => {
    const contributors = CONTRIBUTED[idByName.get(card.querySelector("h3")?.textContent ?? "") ?? ""];
    const expected = contributors ?? ["flyl1u"];
    const list = card.querySelector(`ul[aria-label='${listLabel}']`);
    const links = [...(list?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
    const names = links.map((link) => link.querySelector(".plugin-author__name")?.textContent);
    return links.map((link) => link.getAttribute("href")).join() !== expected.map((login) => `https://github.com/${login}`).join()
      || names.join() !== expected.map((login) => login === "flyl1u" ? "flyliu" : login).join();
  });
  check(cards.length > 0 && wrong.length === 0,
    "Cards show the verified authors in order with links to their GitHub profiles");

  const oneLine = () => [...document.querySelectorAll<HTMLElement>(".plugin-card .plugin-authors")].every((row) => {
    const tops = [...row.children].map((item) => item.getBoundingClientRect().top);
    const names = [...row.querySelectorAll<HTMLElement>(".plugin-author__name")];
    const hidden = names.filter((name) => name.offsetWidth === 0).length;
    return new Set(tops).size === 1 && row.scrollWidth <= row.clientWidth && (hidden === 0 || hidden === names.length);
  });
  const namesShown = (id: string) => {
    const card = cards.find((item) => item.querySelector("h3")?.textContent === items[id].name);
    if (!card) return false;
    const names = [...card.querySelectorAll<HTMLElement>(".plugin-author__name")];
    return names.length > 0 && names.every((name) => name.offsetWidth !== 0);
  };
  // Resize observers report after the next layout, so give them two frames.
  const settle = () => act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
  });
  const fixture = document.getElementById("fixture")!;
  const wideOk = oneLine() && namesShown("relay");
  fixture.style.width = "168px";
  await settle();
  const narrow = oneLine();
  check(wideOk && narrow && !namesShown("relay") && namesShown("dingtalk"),
    "Authors stay on one line; a crowded row shows avatars alone and a short one keeps the name");
  fixture.style.width = "";
  await settle();
  check(oneLine() && namesShown("relay"), "Widening the Relay card restores both names on one line");

  const authors = [...document.querySelectorAll<HTMLAnchorElement>(".plugin-card .plugin-author")];
  // Wait for the shared fetch/decode promises, including requests still in flight when the
  // cards first render. Otherwise a late image can appear after the error events below.
  await act(async () => { await Promise.all(authors.map((author) => loadAuthorAvatar(githubAvatarUrl(author.href)!))); });
  const avatars = [...document.querySelectorAll<HTMLImageElement>(".plugin-card img.plugin-author__avatar")];
  check(avatars.length === authors.length && avatars.every((avatar) => avatar.src.startsWith("blob:") && !avatar.hasAttribute("loading")),
    "Decoded avatars use shared local blob URLs without reloading lazily on every market visit");
  await act(async () => { avatars.forEach((avatar) => avatar.dispatchEvent(new Event("error"))); });
  const fallbacks = [...document.querySelectorAll<HTMLElement>(".plugin-card .plugin-author")];
  check(!document.querySelector(".plugin-card img.plugin-author__avatar") && fallbacks.every((link) => {
    const circle = link.querySelector(".plugin-author__avatar--fallback");
    const name = link.querySelector(".plugin-author__name")?.textContent ?? "";
    return circle?.textContent === name.charAt(0).toUpperCase();
  }), "An avatar that cannot load becomes the initial letter, never a broken image");
}
