import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setClockWeatherSettings, useAutoLocate, useClockWeather } from "../../src/features/weather";
import { setNativePluginEnabled, setNativePluginInstalled } from "../../src/features/plugins/native";
import { weatherLocationCalls } from "./settingsMocks";

const STARTUP = 4_000;
const INTERVAL = 6 * 60 * 60_000;

function Scheduler() {
  const { installed, settings } = useClockWeather();
  useAutoLocate(installed, settings, "zh-CN");
  return null;
}

export async function checkClockWeatherSchedule(check: (condition: unknown, message: string) => void) {
  const original = { setTimeout, clearTimeout, setInterval, clearInterval };
  const pending = new Map<number, { task: () => void; delay: number }>();
  let nextId = -1;
  const schedule = (task: TimerHandler, delay: number) => {
    const id = nextId--;
    pending.set(id, { task: task as () => void, delay });
    return id;
  };
  window.setTimeout = (task, delay, ...args) => delay === STARTUP
    ? schedule(task, delay) : original.setTimeout.call(window, task, delay, ...args);
  window.setInterval = (task, delay, ...args) => delay === INTERVAL
    ? schedule(task, delay) : original.setInterval.call(window, task, delay, ...args);
  window.clearTimeout = (id) => { if (id === undefined || !pending.delete(id)) original.clearTimeout.call(window, id); };
  window.clearInterval = (id) => { if (id === undefined || !pending.delete(id)) original.clearInterval.call(window, id); };

  const container = document.createElement("div");
  let root = createRoot(container);
  const mount = async () => act(async () => root.render(<StrictMode><Scheduler /></StrictMode>));
  const count = () => weatherLocationCalls.length;
  const initial = count();
  try {
    setClockWeatherSettings({ autoLocate: false, showWeather: true });
    await mount();
    check(pending.size === 0 && count() === initial, "The island schedules no location work when automatic location is off");
    await act(async () => root.unmount());
    setClockWeatherSettings({ autoLocate: true });
    root = createRoot(container);
    await mount();
    const [startupId, startup] = [...pending].find(([, timer]) => timer.delay === STARTUP)!;
    const interval = [...pending.values()].find((timer) => timer.delay === INTERVAL)!;
    check(pending.size === 2 && count() === initial && startup && interval, "The island schedules one delayed start and one six-hour interval");
    pending.delete(startupId);
    await act(async () => startup.task());
    check(count() === initial + 1 && weatherLocationCalls[initial], "The startup check is silent and runs once in Strict Mode");
    await act(async () => interval.task());
    check(count() === initial + 1, "A second check within thirty minutes is throttled");
    await act(async () => setClockWeatherSettings({ showWeather: false }));
    check(pending.size === 0, "Turning weather off immediately clears the schedule");
    await act(async () => setClockWeatherSettings({ showWeather: true }));
    check(pending.size === 1, "Turning weather on resumes the periodic schedule");
    await act(async () => setNativePluginEnabled("clockWeather", false));
    check(pending.size === 0, "Disabling the plugin clears scheduled requests");
    await act(async () => setNativePluginEnabled("clockWeather", true));
    await act(async () => setNativePluginInstalled("clockWeather", false));
    check(pending.size === 0, "Uninstalling the plugin clears scheduled requests");
  } finally {
    await act(async () => root.unmount());
    Object.assign(window, original);
  }
}
