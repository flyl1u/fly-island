import { act } from "react";
import type { BatterySnapshot } from "../../src/features/battery/snapshot";
import { NATIVE_PLUGINS_KEY, setNativePluginInstalled } from "../../src/features/plugins/native";
import { TRANSLATIONS } from "../../src/i18n";

/** ?battery=<fixture> installs the Battery plugin for the tour; &batteryDisplay=remaining shows the time left. */
export function prepareBatteryTour(query: URLSearchParams) {
  if (!query.has("battery")) return {};
  const installed: unknown = JSON.parse(localStorage.getItem(NATIVE_PLUGINS_KEY) ?? "[]");
  localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify([...(Array.isArray(installed) ? installed : []), "battery"]));
  return { batteryDisplayMode: query.get("batteryDisplay"), batteryReadoutStyle: query.get("batteryStyle"),
    ...(query.has("batteryAuto") ? { collapsedAutoWidth: true, collapsedAutoWidthMin: 160, collapsedAutoWidthMax: 720 } : {}) };
}

const FULL_MWH = 50_400;
const INITIAL_ENERGY_MWH = 35_800;
let remainingMwh = INITIAL_ENERGY_MWH;
type FullBatteryState = "full" | "unplugged" | "charging" | "below98";
let fullBatteryState: FullBatteryState = "full";
/** The charge each state of the full-charge tour reports: 99% while charging, 98% coming back down. */
const FULL_STATE_PERCENT: Record<FullBatteryState, number> = { full: 100, unplugged: 100, charging: 99, below98: 98 };

export function tourBattery(includeDetails: boolean, fixture: string | null): BatterySnapshot | null {
  if (fixture === "absent") return null;
  const full = fixture === "full";
  const low = fixture === "low";
  const fullPercent = FULL_STATE_PERCENT[fullBatteryState];
  const charging = fixture === "charging" || fixture === "drainingOnAc" || (full && fullBatteryState !== "unplugged");
  const pluggedIn = charging || fixture === "limited";
  return {
    percent: full ? fullPercent : low ? 12 : 71,
    pluggedIn,
    charging,
    secondsRemaining: pluggedIn ? null : low ? 1380 : 7800,
    details: includeDetails && fixture !== "limited"
      ? { remainingMwh: full ? FULL_MWH - (100 - fullPercent) * 504 : remainingMwh - (low ? 29_750 : 0),
        fullMwh: FULL_MWH, designMwh: 56_000, rateMw: charging ? 12_400 : -16_500 }
      : null,
  };
}

export async function runBatteryTour(
  query: URLSearchParams,
  mount: () => void,
  click: (selector: string) => Promise<void>,
  results: HTMLElement,
  restore: () => void,
) {
  const messages: string[] = [];
  const dateNow = Date.now;
  const performanceNow = performance.now.bind(performance);
  const originalPerformanceNow = performance.now;
  const check = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
    messages.push("PASS " + message);
  };
  const settle = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
  /** Three more readings, four seconds apart for the power estimate and half a minute apart for the chart. */
  const sample = async (energyChange: number) => {
    let offset = 0;
    Date.now = () => dateNow() + offset * 31_000;
    performance.now = () => performanceNow() + offset * 4_000;
    for (let index = 0; index < 3; index++) {
      remainingMwh += energyChange;
      offset++;
      await act(async () => window.dispatchEvent(new Event("focus")));
    }
  };
  try {
    await act(async () => mount());
    await settle(500);
    const text = TRANSLATIONS[query.get("lang") === "en" ? "en" : "zh-CN"];
    const t = text.battery;
    const market = text.settings.plugins.market;
    const fixture = query.get("battery");
    const island = () => document.querySelector<HTMLElement>(".island")!;
    const slot = () => document.querySelector<HTMLButtonElement>(".battery-status");
    const readout = () => slot()!.querySelector<HTMLElement>(".battery-readout")!;
    const body = () => readout().querySelector<HTMLElement>(".battery-readout__body")!;
    const layers = () => [...readout().querySelectorAll<HTMLElement>(".battery-readout__value")];
    const shown = () => layers()[0].textContent ?? "";
    const textWidth = () => document.querySelector<HTMLElement>(".island__text-slot")!.offsetWidth;
    const nav = () => document.querySelector<HTMLElement>(".dot-button--battery");
    const saved = () => JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}") as Record<string, unknown>;
    const group = () => [...document.querySelectorAll<HTMLElement>(".settings-group")]
      .find((item) => item.querySelector(".settings-group__title")?.textContent === t.groupTitle);
    const toggle = (title: string) => [...group()!.querySelectorAll<HTMLInputElement>("[role='switch']")]
      .find((input) => [...(input.labels ?? [])].some((label) => label.textContent === title))!;
    if (fixture === "absent") {
      check(!slot() && !nav(), "Installed on a computer without a battery, there is no slot and no page");
      results.textContent = messages.join("\n");
      results.dataset.result = "passed";
      return;
    }

    // Let native-width motion and status-slot presence settle before reading their geometry.
    const settleWidth = async () => {
      for (let index = 0, stable = 0, previous = -1; index < 50; index++) {
        await settle(80);
        const width = island().getBoundingClientRect().width;
        const animating = island().getAnimations().some((animation) => animation.playState === "running");
        stable = !animating && Math.abs(width - previous) < 0.1 ? stable + 1 : 0;
        if (stable >= 3) return;
        previous = width;
      }
    };

    const full = fixture === "full";
    if (full) {
      const refresh = async (state: FullBatteryState, ready?: () => boolean) => {
        fullBatteryState = state;
        await act(async () => window.dispatchEvent(new Event("focus")));
        await settle(650);
        // The width animation can outlast 650 ms on a slow CI runner: wait for it, up to 3 s more.
        for (let waited = 0; ready && !ready() && waited < 3000; waited += 50) await settle(50);
      };
      check(!slot(), "A fully charged battery hides its collapsed reading by default");
      // The initial lyrics -> agent shrink (120 ms delay + 400 ms transition) can outlast the
      // mount settle on a slow runner; wait until the collapsed width stops moving before sampling.
      await settleWidth();
      const hiddenWidth = island().getBoundingClientRect().width;
      const roomForReading = () => !!slot()?.title.includes(t.state.onBattery) && island().getBoundingClientRect().width > hiddenWidth + 20;
      await refresh("unplugged", roomForReading);
      check(roomForReading(), "Unplugging at 100% restores the reading and makes room for it");
      await refresh("full");
      check(!slot(), "Connecting power at 100% hides the reading again");
      await refresh("charging");
      check(!slot(), "The reading stays hidden on the way down to 98%, so the top of a charge never blinks");
      await refresh("below98");
      check(slot()?.title.includes(t.state.charging), "Dropping below 98% brings the reading back while still charging");
      await refresh("charging");
      check(slot()?.title.includes(t.state.charging), "Charging up again from there shows the reading at 99%");
      await refresh("full");
      check(!slot(), "Reaching full charge hides the reading again");
      await click(".island__open-button");
      await click(".dot-button--battery");
      check(document.querySelector(".battery-panel")?.getAttribute("data-state") === "full",
        "The expanded battery page is still available at full charge");
      await click(".island-settings-button");
      await click(".settings-sidebar__item[data-category='battery']");
      const hideWhenFull = toggle(t.hideWhenFull);
      check(hideWhenFull.checked, "The full-charge setting is on by default");
      await act(async () => hideWhenFull.click());
      check(!hideWhenFull.checked && saved().batteryHideWhenFull === false, "Turning off full-charge hiding is saved");
      await click(".island__collapse-target");
      check(island().classList.contains("island--collapsed") && shown() === t.fullCharge, "Turning off full-charge hiding restores the full reading");
    }
    const low = fixture === "low";
    const charging = fixture === "charging";
    const draining = fixture === "drainingOnAc";
    const sampled = charging || draining || query.has("batterySamples");
    const wantsTime = query.get("batteryDisplay") === "remaining";
    const badge = query.get("batteryStyle") === "badge";
    const percentValue = full ? t.fullCharge : low ? "12%" : "71%";
    // The translucent style shows the same reading, unit included.
    const visibleCharge = percentValue;
    const systemTime = fixture === "normal" ? "2:10" : low ? "0:23" : null;
    const isTime = (value: string) => /^\d+:\d\d$/.test(value);
    const button = slot()!;

    check(button.getAttribute("aria-label")?.startsWith(t.buttonLabel(full ? null : percentValue, "").slice(0, -1))
      && shown() === (wantsTime ? systemTime ?? (charging || draining ? "1:11" : visibleCharge) : visibleCharge),
    "The collapsed slot shows the chosen reading: Windows' estimate on battery, the driver's rate while charging, else the charge");
    const fill = readout().querySelector<HTMLElement>(".battery-readout__fill")!;
    const percent = full ? 100 : low ? 12 : 71;
    check(getComputedStyle(body()).borderTopLeftRadius !== "0px"
      && layers().every((layer) => layer.scrollWidth <= body().clientWidth)
      && Math.abs(fill.getBoundingClientRect().width / body().clientWidth - percent / 100) < 0.03,
    "The reading fits inside the rounded battery and the fill matches the charge");
    if (badge) {
      const tone = readout().closest<HTMLElement>(".stage")?.dataset.tone;
      check(layers().length === 1 && readout().dataset.style === "badge"
        && getComputedStyle(layers()[0]).color === (tone === "light" ? "rgb(255, 255, 255)" : "rgb(16, 18, 22)")
        && /^rgba\(/.test(getComputedStyle(body()).backgroundColor) && /^rgb\(/.test(getComputedStyle(fill).backgroundColor),
      "The saved badge style uses theme-aware text, a translucent track and solid charge");
    } else {
      const clipped = layers()[1];
      const clip = clipped ? getComputedStyle(clipped).clipPath : "";
      check(layers().length === 2 && clipped.textContent === shown()
        && (clip.includes(`${100 - percent}%`) || clip.includes(`${percent}%`))
        && getComputedStyle(clipped).color !== getComputedStyle(layers()[0]).color,
      "The default style is inverted exactly where the charge covers it (" + clip + ")");
    }
    check(Boolean(readout().dataset.low) === low
      && (badge || (getComputedStyle(readout()).color !== getComputedStyle(button).color) === low)
      && !readout().hasAttribute("data-runtime-flow"),
    "Only a low battery changes colour; an ordinary discharge keeps the island's text colour");

    await settleWidth();
    // React can swallow a plugin-state write while it batches: the bar then keeps (or loses) the
    // slot and the island keeps its width, and two identical widths would look like a broken width.
    // Say what is installed until the bar agrees, and report the mismatch instead.
    const setInstalled = async (installed: boolean) => {
      for (let attempt = 0; attempt < 6; attempt++) {
        await act(async () => {
          setNativePluginInstalled("battery", !installed);
          setNativePluginInstalled("battery", installed);
        });
        await settleWidth();
        if (Boolean(slot()) === installed) return;
        await settle(80);
      }
      throw new Error(`The battery plugin would not ${installed ? "come back" : "go away"}`
        + ` (slot ${slot() ? "present" : "gone"}, ${island().getBoundingClientRect().width}px)`);
    };
    // The island's width with the slot and without it.
    const withSlot = { island: island().getBoundingClientRect().width, text: textWidth() };
    await setInstalled(false);
    const without = { island: island().getBoundingClientRect().width, text: textWidth() };
    await setInstalled(true);
    const manual = query.has("notch");
    check(!!slot() && (manual ? Math.abs(withSlot.island - without.island) < 2 : withSlot.island >= without.island - 2)
      && withSlot.text > 0 && slot()!.getBoundingClientRect().right <= island().getBoundingClientRect().right,
    `The slot fits the ${manual ? "fixed" : "automatic"} island (${without.island} to ${withSlot.island}px)`);
    if (query.has("batteryAuto")) check(withSlot.island > without.island + 20 && withSlot.text >= without.text - 4,
      `Automatic width measures the battery slot and keeps room for the text (${without.island} to ${withSlot.island}px, text ${without.text} to ${withSlot.text})`);

    if (charging || draining) {
      check(readout().hasAttribute("data-charging") && layers().every((layer) => layer.querySelector("svg")),
        "Until samples arrive the slot follows the driver's charging flag, with a bolt in the reading");
    }
    if (sampled) await sample(draining || !charging ? -20 : 20);
    const title = slot()!.title;
    if (charging) {
      check(isTime(shown()) === wantsTime && title.includes(t.state.charging) && title.includes(t.untilFull("§").split("§")[1])
        && slot()!.getAttribute("aria-description") === title.split("\n")[1],
      "Charging counts down to full from the sampled rate, and says so in the tooltip");
    } else if (draining) {
      check(isTime(shown()) && !readout().hasAttribute("data-charging") && title.includes(t.state.pluggedDischarging)
        && title.includes(t.remaining("§").split("§")[0]),
      "With the charger attached, falling capacity overrides the driver's flag and counts down to empty");
    } else if (full) {
      check(!readout().hasAttribute("data-charging") && !slot()!.getAttribute("aria-description") && title === t.buttonLabel(null, t.state.full),
        "At full charge a stale charging flag shows neither a bolt nor an estimate");
    } else if (systemTime) {
      check(title === `${t.buttonLabel(percentValue, t.state.onBattery)}\n${t.remaining(t.duration(low ? 0 : 2, low ? 23 : 10))}`,
        "The tooltip carries the state and the time left whichever reading is shown");
    }

    await click(".battery-status");
    const panel = document.querySelector<HTMLElement>(".battery-panel")!;
    check(panel && nav()?.getAttribute("aria-current") === "page" && getComputedStyle(nav()!, "::before").backgroundColor !== "rgba(0, 0, 0, 0)",
      "The slot opens the Battery page, whose header entry has a colour of its own");
    const charge = panel.querySelector<HTMLElement>(".battery-panel__percent")!;
    const track = panel.querySelector<HTMLElement>(".battery-panel__track")!;
    const trackFill = panel.querySelector<HTMLElement>(".battery-panel__fill")!;
    check(charge.textContent === (full ? "100%" : percentValue) && parseFloat(getComputedStyle(charge).fontSize) >= 32
      && Math.abs(trackFill.getBoundingClientRect().width / track.getBoundingClientRect().width - percent / 100) < 0.02
      && getComputedStyle(track).borderTopLeftRadius !== "0px" && !panel.querySelector(".battery-panel__scale"),
    "The page says the charge once: a large number over one rounded bar");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    check((getComputedStyle(trackFill).animationName !== "none") === (charging && !reducedMotion),
      "The bar animates only while charging and motion is allowed");
    const expectedState = full ? "full" : charging ? "charging" : draining ? "pluggedDischarging" : fixture === "limited" ? "idle" : "onBattery";
    const state = panel.querySelector<HTMLElement>(".battery-panel__state")!;
    check(panel.dataset.state === expectedState && state.textContent === t.state[expectedState] && Boolean(state.querySelector("svg")) === charging,
      "The status line names the power state, with a bolt only while charging");
    const fact = (key: string) => panel.querySelector<HTMLElement>(`[data-fact='${key}']`)?.textContent ?? null;
    const stat = (key: string) => panel.querySelector<HTMLElement>(`[data-stat='${key}'] dd`)?.textContent ?? null;
    if (fixture === "limited") {
      check(panel.querySelector(".battery-panel__facts")?.textContent === t.detailsUnavailable && !panel.querySelector("dl"),
        "Without capacity data the page says so in one line and draws no empty rows");
    } else {
      check(stat("health") === "90%" && stat("full") === "50.4 Wh" && stat("design") === "56.0 Wh" && /^\d+\.\d Wh$/.test(stat("current") ?? "")
        && new Set([...panel.querySelectorAll("[data-stat]")].map((item) => Math.round(item.getBoundingClientRect().top))).size === 1,
      "What the battery holds now, its full and design capacity and its health share one row");
      if (full) {
        check(fact("runtime") === null && fact("power") === null, "A full battery shows no estimate and no power reading");
      } else {
        const power = fact("power") ?? "";
        check(sampled ? /^\d+\.\d W$/.test(power) && power !== (charging || draining ? "12.4 W" : "16.5 W") : power === "16.5 W",
          `One power reading, the sampled rate once there is one (${power})`);
        check(charging ? fact("runtime")?.endsWith(t.untilFull("§").split("§")[1]) : draining ? fact("runtime")?.startsWith(t.remaining("§").split("§")[0])
          : fact("runtime") === t.remaining(t.duration(low ? 0 : 2, low ? 23 : 10)),
        "The time left matches the collapsed slot's estimate");
      }
    }
    const fitsIsland = (element: HTMLElement) => {
      const content = document.querySelector<HTMLElement>(".island__content")!.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      return bounds.bottom <= content.bottom + 1 && bounds.right <= content.right + 1
        && getComputedStyle(element).overflowY === "visible" && element.scrollWidth <= element.clientWidth + 1;
    };
    check(fitsIsland(panel), "The page fits inside the island without a scrollbar");

    const history = panel.querySelector<HTMLElement>(".battery-history")!;
    if (!sampled) {
      check(history.querySelector(".battery-history__empty")?.textContent === t.historyEmpty && !history.querySelector("svg"),
        "With a single reading the chart says it is recording instead of drawing a dot");
    } else {
      const plot = history.querySelector<SVGSVGElement>(".battery-history__plot")!;
      const line = plot.querySelector(".battery-history__line");
      const area = line?.parentElement?.querySelector(".battery-history__area");
      const axis = [...history.querySelectorAll(".battery-history__axis span")].map((label) => label.textContent).join();
      const times = [...history.querySelectorAll<HTMLTimeElement>(".battery-history__times time")];
      check(line && area && area.getAttribute("points")?.startsWith(line.getAttribute("points") + " ")
        && getComputedStyle(area).fill === getComputedStyle(line).stroke && axis === "100%,50%,0%"
        && times.length === 2 && times[1].textContent === t.now && !history.querySelector("h3"),
      "The chart labels its guide lines and its ends, with no heading of its own");
      check(Boolean(plot.querySelector(".battery-history__point[data-charging]")) === charging, "The latest point is marked as charging only when it is");
      const chart = history.querySelector<HTMLElement>(".battery-history__inspect")!;
      const detail = () => chart.querySelector<HTMLElement>(".battery-history__detail");
      const time = () => detail()?.querySelector("time")?.dateTime;
      await act(async () => chart.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: chart.getBoundingClientRect().right - 1 })));
      const latestTime = time();
      const tip = detail()!.getBoundingClientRect(), plotBox = chart.getBoundingClientRect();
      check(tip.right > plotBox.right - 12 && tip.right <= plotBox.right + 1
        && detail()!.children.length === 3 && getComputedStyle(detail()!).whiteSpace === "nowrap",
      "The sample's details sit over the sample, inside the plot, in three rows that never wrap");
      check(latestTime === times[1].dateTime && detail()?.textContent?.includes(charging ? t.state.charging : t.historyDischarging)
        && detail()?.textContent?.includes(percentValue) && chart.querySelector(".battery-history__selected"),
      "Hover highlights the nearest sample with its time, charge and direction");
      await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
      check(time() && time() !== latestTime && chart.querySelector("[aria-live]")?.textContent?.includes(percentValue),
        "Arrow keys step through the samples and announce the reading");
      await act(async () => chart.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: plotBox.left + 1 })));
      const leftTip = detail()!.getBoundingClientRect();
      check(leftTip.left >= plotBox.left - 1 && leftTip.right <= plotBox.right + 1,
        "At the left edge the box slides right instead of leaving the plot");
      await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      check(!detail(), "Escape closes the sample details");
    }

    await click(".island-settings-button");
    await click(".settings-sidebar__item[data-category='battery']");
    // The page title already says "电池": the group names what it holds instead of repeating it.
    check(group() && t.groupTitle !== t.name && group()!.querySelectorAll(".settings-row").length === 5
      && !group()!.querySelector(".settings-row--indent, [role='spinbutton'], [role='combobox']"),
      "Installed, the plugin has a settings page of its own, whose group names its contents instead of repeating the page title");
    check(!toggle(t.hideFullInBar).checked, "Existing battery profiles keep their expanded bar icon independent of the collapsed readout");
    const displayRow = group()!.querySelector<HTMLElement>(".settings-row")!;
    check(displayRow.querySelector(".settings-row__description")?.textContent === t.displayModeDescription
      && displayRow.querySelector("[role='group']")?.getAttribute("aria-label") === t.displayMode,
    "The charge reading setting says what each of the two readings shows");
    const description = group()!.querySelector<HTMLElement>(".battery-settings__style-description")!;
    const styleRow = description.closest<HTMLElement>(".settings-row")!;
    const styleChoice = styleRow.querySelector<HTMLElement>("[role='group']")!;
    check(description.textContent === t.readoutStyleDescription && styleChoice.getAttribute("aria-label") === t.readoutStyle
      && getComputedStyle(description).color !== getComputedStyle(description.parentElement!).color
      && description.getBoundingClientRect().right < styleChoice.getBoundingClientRect().left
      && styleRow.scrollWidth <= styleRow.clientWidth,
    "The battery appearance setting explains both styles with readable text that fits beside the options");
    const choose = async (label: string) => {
      const option = [...group()!.querySelectorAll<HTMLButtonElement>(".settings-choice__option")].find((item) => item.textContent === label)!;
      await act(async () => option.click());
      check(option.getAttribute("aria-pressed") === "true", `The setting marks ${label} as selected`);
    };
    // Power is only sampled while the collapsed island or the Battery page shows; behind the settings
    // page the slot falls back to the system's estimate, which exists on battery power only.
    const canShowTime = systemTime !== null;
    await choose(t.displayOptions.remaining);
    const slotWidth = slot()!.getBoundingClientRect().width;
    check((canShowTime ? isTime(shown()) : shown() === visibleCharge) && saved().batteryDisplayMode === "remaining",
      "Choosing the time left updates the island at once and is saved");
    await choose(t.readoutStyleOptions.badge);
    check(layers().length === 1 && readout().dataset.style === "badge" && saved().batteryReadoutStyle === "badge"
      && (canShowTime ? isTime(shown()) : shown() === visibleCharge)
      && saved().batteryDisplayMode === "remaining" && slot()!.getBoundingClientRect().width === slotWidth,
    "The badge style is saved without changing the reading or the slot width");
    await choose(t.readoutStyleOptions.inverted);
    check(layers().length === 2 && saved().batteryReadoutStyle === "inverted", "The original style can be restored from settings");
    await choose(t.displayOptions.percent);
    check(shown() === percentValue && saved().batteryDisplayMode === "percent" && slot()!.getBoundingClientRect().width === slotWidth,
      "Back on charge, the slot is exactly as wide as before");
    if (full) {
      const hideWhenFull = toggle(t.hideWhenFull);
      await act(async () => hideWhenFull.click());
      check(hideWhenFull.checked && saved().batteryHideWhenFull === true && !slot(), "Turning the setting on hides the full reading again");
    }
    if (query.has("batterySamples")) {
      await act(async () => toggle(t.historyTitle).click());
      check(saved().batteryHistoryEnabled === false, "Turning the chart off is saved");
      await click(".dot-button--battery");
      const compact = document.querySelector<HTMLElement>(".battery-panel");
      check(compact && !document.querySelector(".battery-history") && fitsIsland(compact), "Without the chart the page is shorter and still fits");
      await click(".island-settings-button");
    }
    await click(".settings-sidebar__item[data-category='plugins']");
    await click(`button[aria-label='${market.uninstallNamed(market.items.battery.name)}']`);
    check(!slot() && !nav() && !document.querySelector(".settings-sidebar__item[data-category='battery']"),
      "Removing the plugin from the market takes the slot, the page and its settings page away");
    results.textContent = messages.join("\n");
    results.dataset.result = "passed";
  } catch (error) {
    results.textContent = [...messages, "FAIL " + String(error)].join("\n");
    results.dataset.result = "failed";
  } finally {
    Date.now = dateNow;
    performance.now = originalPerformanceNow;
    remainingMwh = INITIAL_ENERGY_MWH;
    fullBatteryState = "full";
    restore();
  }
}
