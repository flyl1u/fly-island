export type OffWorkCountdownText = {
  title: string;
  /** Short label on the collapsed island. */
  collapsed: string;
  resting: string;
  finished: string;
  /** Headline for a workday before the lunch start (when the lunch toggle is on). */
  lunchTitle: string;
  /** Headline for a workday after the shift has ended. */
  afterWorkTitle: string;
  /** Headline for a rest day. */
  restTitle: string;
  /** Collapsed labels matching the four phases. */
  collapsedLunch: string;
  collapsedNextWork: string;
  collapsedHolidayRemaining: string;
  payday: string;
  paydayToday: string;
  weekend: string;
  weekendToday: string;
  holiday: string;
  holidayNone: string;
  days: (days: number) => string;
  holidayToday: (name: string) => string;
  /** Keys come from the shared calendar holiday data. */
  holidayNames: Record<string, string>;
  earned: (amount: string) => string;
  settings: {
    title: string;
    shift: string;
    workStart: string;
    workEnd: string;
    lunchEnabled: string;
    lunchStart: string;
    mode: string;
    modeDouble: string;
    modeSingle: string;
    modeAlternate: string;
    anchor: string;
    anchorHint: string;
    payday: string;
    paydayAdjust: string;
    paydayAdjustNone: string;
    paydayAdjustPrevious: string;
    paydayAdjustNext: string;
    showCountdown: string;
    salary: string;
    salaryHint: string;
    salaryAmount: string;
    earnedFontSize: string;
    fontSmall: string;
    fontMedium: string;
    fontLarge: string;
    holiday: string;
    holidayHint: string;
    customHolidays: string;
    customWorkdays: string;
    customHint: string;
    builtIn: string;
    updateHolidays: string;
    updateHolidaysHint: string;
    updating: string;
    updateSuccess: (years: number[]) => string;
    updateFailed: (reason: string) => string;
  };
};

export const zhCN: OffWorkCountdownText = {
  title: "坚持住，距下班只有",
  collapsed: "距下班",
  resting: "今天休息，好好享受",
  finished: "下班啦，辛苦了",
  lunchTitle: "坚持住，距午休只有",
  afterWorkTitle: "下班啦，辛苦了，距上班还有",
  restTitle: "今天休息，好好享受，假期剩余",
  collapsedLunch: "距午休",
  collapsedNextWork: "距上班还有",
  collapsedHolidayRemaining: "假期剩余",
  payday: "发薪日",
  paydayToday: "今天发薪",
  weekend: "周末",
  weekendToday: "今天休息",
  holiday: "节假日",
  holidayNone: "暂无",
  days: (days) => `${days} 天`,
  holidayToday: (name) => name ? `${name}假期中` : "假期中",
  holidayNames: {
    newYear: "元旦", springFestival: "春节", qingming: "清明", labour: "劳动节",
    dragonBoat: "端午", midAutumn: "中秋", nationalDay: "国庆",
  },
  earned: (amount) => `今日已赚 ¥${amount}`,
  settings: {
    title: "下班倒计时",
    shift: "上下班时间",
    workStart: "上班时间",
    workEnd: "下班时间",
    lunchEnabled: "午休倒计时",
    lunchStart: "午休开始时间",
    mode: "工作日",
    modeDouble: "双休（周一至周五）",
    modeSingle: "单休（周一至周六）",
    modeAlternate: "大小周（单双周交替）",
    anchor: "大周起始日",
    anchorHint: "该周双休，下一周单休；任选大周内一天",
    payday: "每月发薪日",
    paydayAdjust: "遇休息日调整",
    paydayAdjustNone: "不调整（固定日期）",
    paydayAdjustPrevious: "遇休息日提前发放",
    paydayAdjustNext: "遇休息日延迟发放",
    showCountdown: "小岛显示距下班倒计时",
    salary: "显示今日收入",
    salaryHint: "按月薪与当月工作日数，结合当天已工作时长折算",
    salaryAmount: "月薪（¥）",
    earnedFontSize: "今日已赚字号",
    fontSmall: "小",
    fontMedium: "中",
    fontLarge: "大",
    holiday: "节假日提示",
    holidayHint: "内置2026-2027年国务院放假安排，可手动补充",
    customHolidays: "补充假期",
    customWorkdays: "补班日",
    customHint: "每行一个日期，格式 YYYY-MM-DD",
    builtIn: "内置：元旦、春节、清明、劳动节、端午、中秋、国庆",
    updateHolidays: "从网络更新节假日",
    updateHolidaysHint: "拉取最新放假安排并覆盖内置数据；失败时保留现有数据",
    updating: "正在更新…",
    updateSuccess: (years) => `已更新 ${years.join("、")} 年节假日`,
    updateFailed: (reason) => `更新失败：${reason}`,
  },
};

export const en: OffWorkCountdownText = {
  title: "Hang in there, off work in",
  collapsed: "Off work in",
  resting: "Rest day — enjoy it",
  finished: "You're off. Nice work",
  lunchTitle: "Hang in there, lunch in",
  afterWorkTitle: "You're off. Nice work — back at work in",
  restTitle: "Rest day — enjoy it, holiday left",
  collapsedLunch: "Lunch in",
  collapsedNextWork: "Back at work in",
  collapsedHolidayRemaining: "Holiday left",
  payday: "Payday",
  paydayToday: "Payday today",
  weekend: "Weekend",
  weekendToday: "Rest day",
  holiday: "Holiday",
  holidayNone: "None",
  days: (days) => `${days}d`,
  holidayToday: (name) => name ? `${name} holiday` : "On holiday",
  holidayNames: {
    newYear: "New Year", springFestival: "Spring Festival", qingming: "Qingming", labour: "Labour Day",
    dragonBoat: "Dragon Boat", midAutumn: "Mid-Autumn", nationalDay: "National Day",
  },
  earned: (amount) => `Earned today ¥${amount}`,
  settings: {
    title: "Off-work countdown",
    shift: "Work hours",
    workStart: "Start time",
    workEnd: "End time",
    lunchEnabled: "Lunch countdown",
    lunchStart: "Lunch start time",
    mode: "Workdays",
    modeDouble: "Two days off (Mon–Fri)",
    modeSingle: "One day off (Mon–Sat)",
    modeAlternate: "Alternating weeks",
    anchor: "Big-week start date",
    anchorHint: "That week has two days off; the next has one. Any date in that week works",
    payday: "Payday of the month",
    paydayAdjust: "Adjust on rest days",
    paydayAdjustNone: "Keep the fixed date",
    paydayAdjustPrevious: "Move to an earlier workday",
    paydayAdjustNext: "Move to a later workday",
    showCountdown: "Show off-work countdown on the island",
    salary: "Show today's earnings",
    salaryHint: "Monthly salary over this month's workdays, prorated by time worked today",
    salaryAmount: "Monthly salary (¥)",
    earnedFontSize: "Earned-today font size",
    fontSmall: "Small",
    fontMedium: "Medium",
    fontLarge: "Large",
    holiday: "Holiday reminders",
    holidayHint: "Built-in 2026–2027 mainland China schedule; add your own below",
    customHolidays: "Extra holidays",
    customWorkdays: "Makeup workdays",
    customHint: "One YYYY-MM-DD date per line",
    builtIn: "Built in: New Year, Spring Festival, Qingming, Labour Day, Dragon Boat, Mid-Autumn, National Day",
    updateHolidays: "Update holidays from the network",
    updateHolidaysHint: "Download the latest schedule and replace the built-in data; keeps the current data on failure",
    updating: "Updating…",
    updateSuccess: (years) => `Updated holidays for ${years.join(", ")}`,
    updateFailed: (reason) => `Update failed: ${reason}`,
  },
};
