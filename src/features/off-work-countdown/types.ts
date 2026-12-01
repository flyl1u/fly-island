/** 双休：周一至周五上班；单休：周一至周六上班；大小周：大周双休、小周单休，按周交替。 */
export type WorkdayMode = "double" | "single" | "alternate";

/** 午休前 / 上班中 / 下班后 / 休息日；展开页与折叠态共用同一判断。 */
export type WorkCountdownPhase = "lunch" | "work" | "afterWork" | "rest";

/** 今日已赚的字号档位；small 为原有默认字号。 */
export type EarnedFontSize = "small" | "medium" | "large";

export type WorkCountdownSettings = {
  /** 上班时间，HH:MM（24 小时制）。 */
  workStart: string;
  /** 下班时间，HH:MM。 */
  workEnd: string;
  /** 午休倒计时开关；开启后，工作日午休开始时间前显示距午休倒计时。 */
  lunchEnabled: boolean;
  /** 午休开始时间，HH:MM（24 小时制）。 */
  lunchStart: string;
  workdayMode: WorkdayMode;
  /** 大周（双休周）中任意一天的日期 YYYY-MM-DD；大小周以它为锚点按 7 天交替。 */
  bigWeekAnchor: string;
  /** 每月发薪日，1–31。 */
  payday: number;
  /** 发薪日落在休息日时的调整方式：不调整 / 提前到最近工作日 / 延后到最近工作日。 */
  paydayAdjust: "none" | "previous" | "next";
  /** 是否在小岛折叠态显示距下班倒计时；展开的插件页始终显示倒计时。 */
  showCountdown: boolean;
  /** 薪资显示开关；关闭时不显示今日收入。 */
  salaryEnabled: boolean;
  /** 月薪；今日收入按当月工作日数与当天已工作时长折算。 */
  monthlySalary: number;
  /** 今日已赚的字号档位；small 为原有默认字号。 */
  earnedFontSize: EarnedFontSize;
  /** 节假日提示开关。 */
  holidayEnabled: boolean;
  /** 用户手动补充的节假日 YYYY-MM-DD。 */
  customHolidays: string[];
  /** 用户手动补充的调休上班日 YYYY-MM-DD。 */
  customWorkdays: string[];
};

export type HolidaySpan = {
  name: string;
  start: string;
  end: string;
};

export type CountdownSnapshot = {
  /** 距今天下班的秒数；休息日或已下班时为 0。 */
  secondsToOffWork: number;
  /** 今天是否需要上班。 */
  isWorkday: boolean;
  /** 节假日名称；今天在假期中时显示。 */
  holidayName: string | null;
  /** 距周末的天数；今天本身就是休息日时为 0。 */
  daysToWeekend: number;
  /** 距下一个发薪日的天数；今天发薪为 0。 */
  daysToPayday: number;
  /** 下一个发薪日的日期 YYYY-MM-DD。 */
  paydayDate: string;
  /** 距下一个节假日的天数；没有数据为 null。 */
  daysToHoliday: number | null;
  /** 下一个节假日的名称与日期；没有数据为 null。 */
  nextHoliday: { name: string; date: string } | null;
  /** 今日已赚，按已工作时长占全天工作时长的比例折算。 */
  earnedToday: number;
  /** 当前显示阶段：午休前 / 上班中 / 下班后 / 休息日。 */
  phase: WorkCountdownPhase;
};
