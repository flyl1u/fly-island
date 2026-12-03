import { act } from "react";

type Fixture = {
  changeMusic: (show: boolean) => void;
  changeAlert: (alert: "quota" | "battery" | null) => void;
  notify: () => Promise<void>;
  settle: () => Promise<void>;
  summary: () => HTMLElement;
  incoming: () => HTMLElement;
  button: () => HTMLButtonElement;
  check: (condition: unknown, label: string) => void;
};

export async function checkCoverTransitions({ changeMusic, changeAlert, notify, settle, summary, incoming, button, check }: Fixture) {
  const cover = ".collapsed-cover";
  const lyric = ".collapsed-lyric";
  await act(async () => changeMusic(true));
  await settle();
  const coverElement = incoming().querySelector(cover);
  const image = coverElement?.getBoundingClientRect();
  const line = incoming().querySelector(lyric)?.getBoundingClientRect();
  const size = coverElement && getComputedStyle(coverElement);
  check(image && line && size?.width === "20px" && size.height === "20px" &&
    Math.abs(image.y + image.height / 2 - line.y - line.height / 2) < 1 && line.x > image.right,
  "20px 封面与歌词垂直居中，保留文字间距");

  const originalMatchMedia = window.matchMedia;
  try {
    for (const alert of [null, "quota", "battery", "reducedMotion"] as const) {
      const isMessage = alert === null || alert === "reducedMotion";
      if (alert === "reducedMotion") {
        window.matchMedia = (query) => query === "(prefers-reduced-motion: reduce)"
          ? { ...originalMatchMedia.call(window, query), matches: true } : originalMatchMedia.call(window, query);
      }
      if (isMessage) await notify();
      else await act(async () => changeAlert(alert));
      const outgoing = summary().querySelector(".island__summary-layer--outgoing");
      check(!incoming().querySelector(cover) && (alert === "reducedMotion" ? !outgoing :
        outgoing?.querySelector(cover) && outgoing.querySelector(lyric)), `${alert ?? "消息"}只在共同离场层保留歌词与封面`);
      await settle();
      check(!summary().querySelector(cover), `${alert ?? "消息"}显示期间无封面`);
      await act(async () => { if (isMessage) button().click(); else changeAlert(null); });
      check(incoming().querySelector(cover) && incoming().querySelector(lyric), `${alert ?? "消息"}结束后封面与歌词一同返回`);
      await settle();
    }
  } finally {
    window.matchMedia = originalMatchMedia;
    await act(async () => changeMusic(false));
    await settle();
  }
}
