type Check = (condition: unknown, message: string) => void;

/*
 * Issue #177: the collapsed bar's text, and later the open page, sat higher than the island's
 * frame until a restart. The containers that only clip the island had overflow: hidden, which
 * hides scrollbars but still lets focus() and scrollIntoView() scroll them, and the scroll stayed.
 * Run in the collapsed state: the hidden page panel reaches far below the 38px bar.
 */
export function checkStructuralClip(check: Check) {
  const bar = document.querySelector<HTMLElement>(".island__collapsed")!;
  const island = document.querySelector<HTMLElement>(".island")!;
  const offset = () => bar.getBoundingClientRect().top - island.getBoundingClientRect().top;
  const before = offset();
  const clips = [".island__surface", ".island__surface-contents", "body", "#root"]
    .map((selector) => document.querySelector<HTMLElement>(selector)!);
  document.querySelector<HTMLElement>(".island__content")!.scrollIntoView({ block: "end" });
  document.querySelector<HTMLElement>(".island__expanded button")?.scrollIntoView({ block: "end" });
  clips.forEach((element) => { element.scrollTop = 40; });
  const scrolled = clips.filter((element) => element.scrollTop !== 0).map((element) => element.className || element.id || element.tagName);
  // Shouldered, .island__surface is visible and .island__surface-contents clips: neither scrolls.
  const notClip = [".island__surface", ".island__surface-contents", "body", "#root"]
    .filter((selector) => !["clip", "visible"].includes(getComputedStyle(document.querySelector(selector)!).overflowY));
  check(!scrolled.length && !notClip.length && offset() === before,
    `只负责裁剪的容器不能被滚动，收起栏文字留在岛内（滚动了：${scrolled.join() || "无"}，非 clip：${notClip.join() || "无"}，偏移 ${before}→${offset()}）`);
}
