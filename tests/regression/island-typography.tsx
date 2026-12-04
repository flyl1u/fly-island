import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import "../../src/windows/island/IslandApp.css";
import "../../src/windows/island/IslandCollapsedBar.css";
import "../../src/features/media/CollapsedLyric.css";
import "../../src/features/centered-clock/CollapsedCenteredClock.css";
import "../../src/features/off-work-countdown/OffWorkCountdownPanel.css";
import "../../src/features/weather/CollapsedClock.css";
import "../../src/features/weather/CollapsedWeather.css";
import "../../src/features/battery/BatteryReadout.css";
import "../../src/features/messages/CollapsedMessageContent.css";
import "../../src/features/messages/MessageNoticeReader.css";
import "../../src/features/messages/mail/MailOtpCode.css";
import "../../src/features/agent-status/QuotaAlertPopup.css";
import "../../src/features/device-battery/BatteryAlertPopup.css";
import "../../src/features/plugins/PluginPanel.css";
import "../../src/features/eye-care/EyeCareIslandPanel.css";
import { act, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { localIslandFontStyle } from "../../src/features/appearance/localFont";
import { BatteryReadout } from "../../src/features/battery/BatteryReadout";
import { CollapsedCenteredClock } from "../../src/features/centered-clock/CollapsedCenteredClock";
import { CollapsedClock } from "../../src/features/weather/CollapsedClock";
import { CollapsedWeather } from "../../src/features/weather/CollapsedWeather";
import { CollapsedLyric } from "../../src/features/media/CollapsedLyric";
import { CollapsedMessageContent } from "../../src/features/messages/CollapsedMessageContent";
import { QuotaAlertPopup } from "../../src/features/agent-status/QuotaAlertPopup";
import { BatteryAlertPopup } from "../../src/features/device-battery/BatteryAlertPopup";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import type { IslandFont } from "../../src/features/appearance/types";
import type { MediaState } from "../../src/features/media/api";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");

const MEDIA: MediaState = {
  available: true,
  audioActive: true,
  audioPeak: 0.4,
  playbackStatus: "playing",
  title: "晴天",
  artist: "周杰伦",
  album: "",
  thumbnail: null,
  positionMs: 12000,
  durationMs: 260000,
  canSeek: true,
  canNext: true,
  canPrevious: true,
  shuffleActive: null,
  canShuffle: false,
  repeatMode: "none",
  canRepeat: false,
  volume: 0.8,
  sourceApp: null,
  activeSessionId: null,
  sessions: [],
  updatedAt: Date.now(),
};

const LYRICS_SETTINGS = {
  lyricsEnabled: true,
  lyricsOnline: false,
  lyricsFolder: "",
  lyricWordFill: false,
  lyricMarquee: false,
  lyricsOffsetMs: 0,
};

const CENTERED_CLOCK = {
  showTime: true,
  showSeconds: true,
  hourCycle: "12" as const,
  showDate: true,
  showWeekday: true,
  dateFirst: false,
  dateFormat: "MM-DD",
};

const WEATHER_LOCATION = { name: "Beijing", latitude: 39.9, longitude: 116.4 };
const WEATHER_READING = { temperature: 23, code: 2, observedAt: Date.now(), fetchedAt: Date.now() };
const MESSAGE_PREVIEW = {
  id: "m1",
  source: "qq" as const,
  title: "小明",
  body: "会议推迟十分钟",
  receivedAt: Date.now(),
  dedupeKey: "qq:1",
};

type Mode = { label: string; fontFamily: IslandFont; localFontFamily: string; fontScale: number };
const MODES: readonly Mode[] = [
  { label: "system", fontFamily: "system", localFontFamily: "", fontScale: 1 },
  { label: "system-120", fontFamily: "system", localFontFamily: "", fontScale: 1.2 },
  { label: "pixel", fontFamily: "pixel", localFontFamily: "", fontScale: 1 },
  { label: "local", fontFamily: "local", localFontFamily: "TestCustomIslandFont", fontScale: 1 },
];

function Fixture({ mode }: { mode: Mode }) {
  const stageStyle: CSSProperties = {
    ...localIslandFontStyle({ fontFamily: mode.fontFamily, localFontFamily: mode.localFontFamily }),
    "--island-font-scale": mode.fontScale,
  } as CSSProperties;
  return (
    <I18nProvider>
      <div className={`stage stage--font-${mode.fontFamily}`} style={stageStyle}>
        <div className="island__collapsed">
          <span className="island__brand">Fly Island</span>
          <span className="island__todo-count">剩余 3 个待办</span>
          <span className="island__active-task">
            <span className="island__active-task-title">整理接口文档</span>
            <span className="island__timer-pill">14:32</span>
          </span>
          <span className="island__agent-session">
            <span className="island__agent-session-title">Codex · 修复构建</span>
          </span>
          <CollapsedLyric mediaState={MEDIA} lyricsSettings={LYRICS_SETTINGS} lines={[{ timeMs: 0, text: "故事的小黄花" }]} active />
          <CollapsedCenteredClock settings={CENTERED_CLOCK} active />
          <button className="off-work-countdown__collapsed" type="button">02:34:56</button>
          <CollapsedClock active />
          <CollapsedWeather location={WEATHER_LOCATION} reading={WEATHER_READING} />
          <BatteryReadout readoutStyle="inverted" value="71%" level={{ percent: 71, state: "onBattery", low: false }} />
          <BatteryReadout readoutStyle="badge" value="71%" level={{ percent: 71, state: "onBattery", low: false }} />
          <button className="island-shelf-count" type="button"><span>2</span></button>
          <button className="island-agent-count" type="button">3</button>
          <button className="message-action mail-otp-code" type="button">482910</button>
          <CollapsedMessageContent preview={MESSAGE_PREVIEW} enabled contentKey="msg">
            <span />
          </CollapsedMessageContent>
          <QuotaAlertPopup alert={{ agent: "codex", window: "fiveHour", kind: "low", used: 90, resetsAt: null }} />
          <BatteryAlertPopup alert={{ id: "airpods", name: "AirPods", percent: 15 }} />
        </div>
        <div className="island__content">
          <section className="plugin-panel">
            <h2 className="plugin-panel__headline">2 项任务</h2>
            <p className="plugin-panel__note">进度监控中</p>
            <div className="plugin-panel__row">
              <span className="plugin-panel__title">阅读计划</span>
              <span className="plugin-panel__value">59%</span>
              <p className="plugin-panel__detail">按计划进行</p>
            </div>
            <button className="plugin-panel__action" type="button">刷新</button>
          </section>
          <section className="eye-care-island">
            <h2 className="eye-care-island__headline">用眼中</h2>
            <span className="eye-care-island__value">25:00</span>
            <p className="eye-care-island__note">护眼提醒已开启</p>
          </section>
          <section className="off-work-countdown">
            <p className="off-work-countdown__clock">02:34:56</p>
            <span className="off-work-countdown__value">18:00</span>
          </section>
        </div>
      </div>
    </I18nProvider>
  );
}

const PRIMARY_SELECTORS = [
  ".island__todo-count",
  ".island__active-task",
  ".island__agent-session",
  ".collapsed-lyric",
  ".off-work-countdown__collapsed",
  ".island-message-preview",
  ".agent-quota-alert__text",
  ".device-battery-alert__text",
];

// The idle title's size, so the clock's and weather's digits sit on its baseline.
const DISPLAY_SELECTORS = [".island__brand", ".collapsed-clock", ".collapsed-weather"];

const SECONDARY_SELECTORS = [
  ".island__timer-pill",
  ".island-shelf-count",
  ".island-agent-count",
  ".message-action.mail-otp-code",
  ".battery-readout[data-style='inverted']",
  ".battery-readout[data-style='badge']",
  ".collapsed-centered-clock__precision",
  ".collapsed-centered-clock__date",
];

const PANEL_SELECTORS = [
  ".plugin-panel__headline",
  ".plugin-panel__title",
  ".plugin-panel__value",
  ".plugin-panel__detail",
  ".plugin-panel__action",
  ".eye-care-island__headline",
  ".eye-care-island__value",
  ".off-work-countdown__clock",
  ".off-work-countdown__value",
];

const TABULAR_SELECTORS = [
  ".island__todo-count",
  ".island__timer-pill",
  ".island-shelf-count",
  ".island-agent-count",
  ".collapsed-clock",
  ".collapsed-weather",
  ".off-work-countdown__collapsed",
  ".collapsed-centered-clock",
  ".battery-readout[data-style='inverted']",
  ".battery-readout[data-style='badge']",
];

const results = document.getElementById("results")!;
const root = createRoot(document.getElementById("root")!);
const messages: string[] = [];

function check(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
}

try {
  for (const mode of MODES) {
    await act(async () => { root.render(<Fixture mode={mode} />); });
    const stage = document.querySelector<HTMLElement>(".stage")!;
    const rootFamily = getComputedStyle(stage).fontFamily;
    const expectedWeight = mode.fontFamily === "pixel" ? "400" : "600";
    const expectedSize = (mode.fontFamily === "pixel" ? 14 : 13) * mode.fontScale;
    const expectedClockSize = Math.min(17, Math.max(10, 16 * mode.fontScale));

    if (mode.fontFamily === "pixel") {
      check(rootFamily.includes("Fusion Pixel"), `${mode.label}: 根字体应用 Fusion Pixel（${rootFamily}）`);
    } else if (mode.fontFamily === "local") {
      check(rootFamily.includes("TestCustomIslandFont"), `${mode.label}: 根字体应用本地自定义字体（${rootFamily}）`);
    }

    for (const selector of PRIMARY_SELECTORS) {
      const element = stage.querySelector<HTMLElement>(selector);
      check(element, `${mode.label}: 存在 ${selector}`);
      const style = getComputedStyle(element!);
      check(style.fontFamily === rootFamily, `${mode.label}: ${selector} 继承岛屿字体（${style.fontFamily}）`);
      check(style.fontWeight === expectedWeight, `${mode.label}: ${selector} 字重为 ${expectedWeight}（实际 ${style.fontWeight}）`);
      check(Math.abs(parseFloat(style.fontSize) - expectedSize) < 0.05, `${mode.label}: ${selector} 字号为 ${expectedSize}px（实际 ${style.fontSize}）`);
      check(style.letterSpacing === "normal", `${mode.label}: ${selector} 无负字距（实际 ${style.letterSpacing}）`);
    }

    const clockTime = stage.querySelector<HTMLElement>(".collapsed-centered-clock__time")!;
    const clockStyle = getComputedStyle(clockTime);
    check(clockStyle.fontFamily === rootFamily && clockStyle.fontWeight === expectedWeight
      && Math.abs(parseFloat(clockStyle.fontSize) - expectedClockSize) < 0.05 && clockStyle.letterSpacing === "normal",
    `${mode.label}: 居中时钟时间继承字体、字重 ${expectedWeight}、字号 ${expectedClockSize}px、正常字距`);

    const expectedDisplaySize = (mode.fontFamily === "pixel" ? 14 : 15) * mode.fontScale;
    for (const selector of DISPLAY_SELECTORS) {
      const element = stage.querySelector<HTMLElement>(selector);
      check(element, `${mode.label}: 存在 ${selector}`);
      const style = getComputedStyle(element!);
      check(style.fontFamily === rootFamily && style.fontWeight === expectedWeight
        && Math.abs(parseFloat(style.fontSize) - expectedDisplaySize) < 0.05 && style.letterSpacing === "normal",
      `${mode.label}: ${selector} 继承字体、字重 ${expectedWeight}、字号 ${expectedDisplaySize}px（实际 ${style.fontSize}）`);
    }

    const brand = stage.querySelector<HTMLElement>(".island__brand")!;
    const brandStyle = getComputedStyle(brand);
    check(brandStyle.fontFamily === rootFamily && brandStyle.fontWeight === expectedWeight,
      `${mode.label}: 岛屿标题继承字体与统一字重 ${expectedWeight}`);

    for (const selector of SECONDARY_SELECTORS) {
      const element = stage.querySelector<HTMLElement>(selector);
      check(element, `${mode.label}: 存在 ${selector}`);
      const style = getComputedStyle(element!);
      check(style.fontFamily === rootFamily, `${mode.label}: ${selector} 继承岛屿字体（${style.fontFamily}）`);
      check(style.fontWeight === expectedWeight, `${mode.label}: ${selector} 字重为 ${expectedWeight}（实际 ${style.fontWeight}）`);
    }

    for (const selector of PANEL_SELECTORS) {
      const element = stage.querySelector<HTMLElement>(selector);
      check(element, `${mode.label}: 存在 ${selector}`);
      const style = getComputedStyle(element!);
      check(style.fontFamily === rootFamily, `${mode.label}: 展开插件面板 ${selector} 继承岛屿字体`);
    }

    for (const selector of TABULAR_SELECTORS) {
      const element = stage.querySelector<HTMLElement>(selector)!;
      check(getComputedStyle(element).fontVariantNumeric.includes("tabular-nums"),
        `${mode.label}: ${selector} 使用等宽数字 tabular-nums`);
    }
  }

  root.unmount();
  results.textContent = `${messages.join("\n")}\n\nALL PASS (${messages.length} checks)`;
  results.dataset.result = "passed";
} catch (error) {
  results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  results.dataset.result = "failed";
}
