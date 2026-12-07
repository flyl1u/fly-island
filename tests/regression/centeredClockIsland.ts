import { act } from "react";
import { emit } from "@tauri-apps/api/event";
import { ISLAND_POSITION_CLEARED_EVENT } from "../../src/windows/island/api";
import { dragIslandFrom } from "./islandTourGestures";

export async function checkCenteredClockIsland(
  check: (condition: unknown, message: string) => void,
  drags?: Record<string, unknown>[],
) {
  const bar = document.querySelector<HTMLElement>(".island__collapsed")!;
  const clock = bar.querySelector<HTMLElement>(".island__centered-clock");
  check(Boolean(clock) && bar.querySelectorAll(".collapsed-centered-clock").length === 1,
    "已安装时钟在折叠岛中只显示一个居中实例");
  check(Boolean(clock?.querySelector(".collapsed-centered-clock__time"))
    && Boolean(clock?.querySelector(".collapsed-centered-clock__date")), "时钟与日期按设置显示");
  if (clock) {
    const box = clock.getBoundingClientRect();
    const island = bar.getBoundingClientRect();
    check(Math.abs((box.left + box.right) / 2 - (island.left + island.right) / 2) < 1
      && Math.abs((box.top + box.bottom) / 2 - (island.top + island.bottom) / 2) < 1,
    "时钟位于折叠岛几何中心");
    const stage = bar.closest<HTMLElement>(".stage")!;
    const time = clock.querySelector<HTMLElement>(".collapsed-centered-clock__time")!;
    const timeStyle = getComputedStyle(time);
    check(timeStyle.fontFamily === getComputedStyle(stage).fontFamily
      && timeStyle.fontWeight === "600" && timeStyle.letterSpacing === "normal",
    "居中时钟时间继承岛屿字体、使用统一字重且无负字距");
    const weatherAndMusic = [...bar.querySelectorAll<HTMLElement>(".island__status-slot:not([inert])")];
    check(weatherAndMusic.some((slot) => slot.querySelector(".music-wave-button")), "居中时钟保留音量波形入口");
    if (drags) {
      const before = drags.length;
      await dragIslandFrom(".island__clock-side", false, true);
      await dragIslandFrom(".island__clock-side--end", false, true);
      check(drags.length === before + 2 && !bar.closest(".island")?.classList.contains("island--expanded"),
        "居中时钟两侧空白区支持普通拖动，且拖动松手后不误触展开");
      drags.length = before;
      await act(async () => { await emit(ISLAND_POSITION_CLEARED_EVENT, null); });
    }
    bar.style.setProperty("--collapsed-island-width", "200px");
    try {
      const narrowClock = clock.getBoundingClientRect();
      check(narrowClock.width >= time.getBoundingClientRect().width && weatherAndMusic.every((slot) => {
        const status = slot.getBoundingClientRect();
        return status.right <= narrowClock.left || status.left >= narrowClock.right;
      }), "窄岛的时钟仍可读且不覆盖两侧状态位");
    } finally {
      bar.style.removeProperty("--collapsed-island-width");
    }
  }
  check(!bar.querySelector(".collapsed-clock"), "居中时钟不与时间天气的原时间位重叠");
}
