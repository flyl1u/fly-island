import type { BatteryState } from "../../features/battery/display";
import type { BatteryDisplayMode, BatteryReadoutStyle } from "../../features/battery/preferences";

export type BatteryText = {
  name: string;
  /** The page's one group: the page title already names the plugin, so this names what it holds. */
  groupTitle: string;
  displayMode: string;
  displayModeDescription: string;
  displayOptions: Record<BatteryDisplayMode, string>;
  readoutStyle: string;
  readoutStyleDescription: string;
  readoutStyleOptions: Record<BatteryReadoutStyle, string>;
  hideWhenFull: string;
  hideWhenFullDescription: string;
  hideFullInBar: string;
  hideFullInBarDescription: string;
  historyTitle: string;
  historyDescription: string;
  noBattery: string;
  historyInspect: string;
  historyNotCharging: string;
  historyDischarging: string;
  historyEmpty: string;
  historySummary: (from: string, to: string) => string;
  now: string;
  fullCharge: string;
  state: Record<BatteryState, string>;
  buttonLabel: (percent: string | null, status: string) => string;
  detailsUnavailable: string;
  remaining: (duration: string) => string;
  untilFull: (duration: string) => string;
  duration: (hours: number, minutes: number) => string;
  health: string;
  current: string;
  full: string;
  design: string;
};

const zhDuration = (hours: number, minutes: number) => hours === 0
  ? minutes + " 分钟"
  : hours + " 小时" + (minutes === 0 ? "" : " " + minutes + " 分");
const enDuration = (hours: number, minutes: number) => [
  hours ? hours + " hr" : "",
  minutes || !hours ? minutes + " min" : "",
].filter(Boolean).join(" ");

export const zhCN: BatteryText = {
  name: "笔记本电池",
  groupTitle: "显示与外观",
  displayMode: "岛上显示",
  displayModeDescription: "「百分比」显示当前电量，「剩余时间」显示预计续航或充满时间（如 2:10），暂无估算时显示百分比。",
  displayOptions: { percent: "百分比", remaining: "剩余时间" },
  readoutStyle: "电池外观",
  readoutStyleDescription: "「经典反色」在电量填充边缘反色显示；「半透明底」以半透明底槽配纯色数字，不随填充边界变色。",
  readoutStyleOptions: { inverted: "经典反色", badge: "半透明底" },
  hideWhenFull: "满电时隐藏",
  hideWhenFullDescription: "接通电源且满电时隐藏收起态的电池读数，降到 98% 以下或拔掉电源后恢复。",
  hideFullInBar: "充满电时隐藏图标",
  hideFullInBarDescription: "接通电源且充满，或达到 80% 且不再充电时，隐藏图标栏的电池入口。拔掉电源后恢复。",
  historyTitle: "电量曲线",
  historyDescription: "在笔记本电池页绘制最近 24 小时的电量变化，仅保存在内存中，退出后清除。",
  noBattery: "未检测到内置电池，岛上将不显示笔记本电池。",
  historyInspect: "按左右方向键查看采样",
  historyNotCharging: "未充电",
  historyDischarging: "放电中",
  historyEmpty: "正在记录电量变化…",
  historySummary: (from, to) => `电量从 ${from} 变化到 ${to}`,
  now: "现在",
  fullCharge: "满电",
  state: {
    charging: "充电中",
    full: "已充满",
    plugged: "已接电源",
    idle: "已接电源 · 未充电",
    pluggedDischarging: "已接电源 · 放电中",
    onBattery: "使用电池",
    unknown: "电池状态暂不可用",
  },
  buttonLabel: (percent, status) => "笔记本电池" + (percent ? " " + percent : "") + "，" + status,
  detailsUnavailable: "电池详情暂不可用",
  remaining: (duration) => `预计可用 ${duration}`,
  untilFull: (duration) => `约 ${duration}后充满`,
  duration: zhDuration,
  health: "电池健康",
  current: "当前容量",
  full: "满电容量",
  design: "设计容量",
};

export const en: BatteryText = {
  name: "Laptop Battery",
  groupTitle: "Display & appearance",
  displayMode: "On the island",
  displayModeDescription: "Percentage shows the charge level. Time left shows estimated runtime or time until full (e.g. 2:10), falling back to percentage when unavailable.",
  displayOptions: { percent: "Percentage", remaining: "Time left" },
  readoutStyle: "Battery appearance",
  readoutStyleDescription: "Inverted flips text color at the fill edge; Translucent pairs a tinted track with solid, uniform text.",
  readoutStyleOptions: { inverted: "Inverted", badge: "Translucent" },
  hideWhenFull: "Hide when fully charged",
  hideWhenFullDescription: "Hide the collapsed battery reading at full charge on AC; it comes back below 98% or once unplugged.",
  hideFullInBar: "Hide icon when fully charged",
  hideFullInBarDescription: "Hide the battery button on AC at full charge, or at 80% or above when no longer charging. It returns when unplugged.",
  historyTitle: "Charge history",
  historyDescription: "Chart charge changes over the last 24 hours on the Laptop Battery page; kept in memory only and cleared on exit.",
  noBattery: "No built-in battery detected; Laptop Battery will not appear on the island.",
  historyInspect: "Use Left or Right to inspect samples",
  historyNotCharging: "Not charging",
  historyDischarging: "Discharging",
  historyEmpty: "Recording charge…",
  historySummary: (from, to) => `Charge from ${from} to ${to}`,
  now: "Now",
  fullCharge: "Full",
  state: {
    charging: "Charging",
    full: "Fully charged",
    plugged: "Plugged in",
    idle: "Plugged in, not charging",
    pluggedDischarging: "Plugged in, discharging",
    onBattery: "On battery",
    unknown: "Battery status unavailable",
  },
  buttonLabel: (percent, status) => "Laptop battery" + (percent ? " " + percent : "") + ", " + status,
  detailsUnavailable: "Battery details unavailable",
  remaining: (duration) => `About ${duration} left`,
  untilFull: (duration) => `About ${duration} until full`,
  duration: enDuration,
  health: "Health",
  current: "Now",
  full: "Full charge",
  design: "Design",
};
