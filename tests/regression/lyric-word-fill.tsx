import "../../src/styles/tokens.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { CollapsedLyric } from "../../src/features/media/CollapsedLyric";
import type { MediaState } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { LyricsSettingsSection } from "../../src/features/media/lyrics/LyricsSettingsSection";
import { LyricsView } from "../../src/features/media/lyrics/LyricsView";
import { parseLrc } from "../../src/features/media/lyrics/lrc";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/features/appearance/settings";

const preview = new URLSearchParams(location.search).has("preview");
if (!preview) localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: !preview });
const root = createRoot(document.getElementById("fixture")!);
const results = document.getElementById("results")!;
const passed: string[] = [];
const lrc = [
  "[00:01.00]<00:01.00>逐字<00:03.00><00:04.00>歌词填充<00:08.00>",
  "[00:09.00]普通歌词",
  "[00:14.00]<00:14.00>这是一句非常非常长的逐字填色歌词，用来验证在窄小岛上同时开启逐字填充与超长滚动时互不干扰<00:22.00>",
  "[00:25.00]<00:25.00>先<00:25.12>",
  "[00:25.12]<00:25.12>后<00:25.80>",
].join("\n");
const queries: Array<Record<string, unknown>> = [];
mockIPC((command, payload) => {
  if (command !== "get_lyrics") return null;
  const query = (payload as { query: Record<string, unknown> }).query;
  queries.push(query);
  return { source: "qqmusic", lrc };
});
const base: MediaState = { ...DEFAULT_MEDIA_STATE, title: "逐字测试", artist: "歌手", available: true,
  sourceApp: "QQMusic.exe", trackId: "QQ-97773", playbackStatus: "paused", positionMs: 2000, durationMs: 60_000, updatedAt: Date.now() };

async function render(state: Partial<MediaState> = {}, active = true, fill = true, offset = 0, marquee = false) {
  await act(async () => {
    root.render(<StrictMode><CollapsedLyric active={active} mediaState={{ ...base, ...state }}
      lyricsSettings={{ lyricsFolder: "", lyricsOnline: true, lyricsChinese: true, lyricsOffsetMs: offset, lyricWordFill: fill, lyricMarquee: marquee }} /></StrictMode>);
  });
}
const words = () => [...document.querySelectorAll<HTMLElement>(".collapsed-lyric__word")];
const text = () => document.querySelector<HTMLElement>(".collapsed-lyric")!;
const tick = () => act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
function check(ok: unknown, label: string) {
  if (!ok) throw new Error(label);
  passed.push(`PASS ${label}`);
}

if (preview) {
  root.render(<CollapsedLyric active mediaState={{ ...base, playbackStatus: "playing", positionMs: 1000, updatedAt: Date.now() }}
    lyricsSettings={{ lyricsFolder: "", lyricsOnline: true, lyricsChinese: true, lyricWordFill: true, lyricsOffsetMs: 0 }} />);
  results.remove();
} else try {
  await render(); await tick();
  check(words().length === 2 && text().textContent === "逐字歌词填充", "逐字标签保持原文，不增加测量文字或重复内容");
  check(queries[0].sourceAppId === "QQMusic.exe" && queries[0].trackId === "QQ-97773", "歌曲 ID 和播放器 AUMID 传给原生歌词源");
  check(words()[0].style.animationDelay === "-1000ms" && words()[0].style.animationDuration === "2000ms", "暂停在词中间时从对应比例填充");
  check(words().every((word) => getComputedStyle(word).animationPlayState === "paused"), "暂停时不继续填充");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  check(getComputedStyle(words()[0]).animationTimingFunction === (reduced ? "steps(1, start)" : "linear"), "减少动态效果时逐词点亮，普通模式平滑填充");
  const filledStyle = getComputedStyle(words()[0]);
  const paused = Number.parseFloat(filledStyle.maskPosition);
  check(reduced ? paused === 0 : Math.abs(paused - 50) < 1, "文字渐变位置与半词时间对应");
  check(filledStyle.color === getComputedStyle(text()).color && filledStyle.fontWeight === getComputedStyle(text()).fontWeight,
    "逐字填充继承收起岛歌词的原有字色与字重");

  await render({ positionMs: 1500, updatedAt: Date.now() }); await tick();
  check(words()[0].style.animationDelay === "-500ms", "同一句内 seek 立即重建动画起点");
  await render({ positionMs: 2000, updatedAt: Date.now() }, true, true, 500);
  check(words()[0].style.animationDelay === "-500ms", "歌词校准同时移动逐字时间");

  await render({ positionMs: 1000, updatedAt: Date.now(), playbackStatus: "playing" }); await tick();
  const word = words()[0]; const box = text().getBoundingClientRect();
  const before = Number.parseFloat(getComputedStyle(word).maskPosition);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)); });
  const after = Number.parseFloat(getComputedStyle(word).maskPosition);
  check(reduced || after < before, "播放中填充随浏览器动画帧前进");
  check(word === words()[0] && text().getBoundingClientRect().width === box.width && text().getBoundingClientRect().height === box.height,
    "填充期间 DOM 与布局尺寸不变");
  await render({ positionMs: 2000, playbackStatus: "playing" }, false);
  check(words().every((word) => word.style.animationPlayState === "paused"), "折叠歌词不可见时停掉填充");
  await render({ positionMs: 2000, updatedAt: Date.now() }, true, false);
  check(words().length === 0 && text().textContent === "逐字歌词填充", "关闭设置只显示原来的行级文字");
  const previousBar = text();
  await render({ positionMs: 9500, updatedAt: Date.now() });
  check(words().length === 0 && text().textContent === "普通歌词", "没有逐字数据时仍显示普通歌词");
  check(text() === previousBar && text().getAnimations({ subtree: true }).length === 0,
    "收起岛原位置直接换句，不播放竖向入场动画");
  await render({ trackId: "QQ-new", positionMs: 2000 });
  check(queries.some((query) => query.trackId === "QQ-new" && query.wordFill === true)
    && queries.some((query) => query.trackId === "QQ-97773" && query.wordFill === false), "歌曲 ID 和逐字开关变化会触发对应查询");
  await act(async () => root.render(<I18nProvider><LyricsView lines={parseLrc(lrc)} mediaState={{ ...base, updatedAt: Date.now() }} offsetMs={0} wordFillEnabled /></I18nProvider>));
  const expanded = document.querySelector<HTMLElement>(".lyrics-view__word");
  check(Boolean(expanded) && Math.abs(Number.parseFloat(getComputedStyle(expanded!).maskPosition) - (reduced ? 0 : 50)) < 1,
    "展开态逐字歌词在当前词中间显示填充");
  check(getComputedStyle(expanded!).color === getComputedStyle(expanded!.parentElement!).color
    && getComputedStyle(expanded!).fontWeight === getComputedStyle(expanded!.parentElement!).fontWeight, "展开态填充同样保留原字色与字重");
  const betweenRapidLines = { ...base, positionMs: 25_060, updatedAt: Date.now() };
  await render(betweenRapidLines);
  check(words()[0]?.textContent === "先" && words()[0].style.animationDelay === "-60ms", "折叠态短句按实际时间填完，紧接的下一句不会抢先显示");
  await act(async () => root.render(<I18nProvider><LyricsView lines={parseLrc(lrc)} mediaState={betweenRapidLines} offsetMs={0} wordFillEnabled /></I18nProvider>));
  const rapidWord = document.querySelector<HTMLElement>(".lyrics-view__word");
  check(rapidWord?.textContent === "先" && rapidWord.style.animationDelay === "-60ms", "展开态也按实际时间填充相邻的短句");
  check(!normalizeSettings({ lyricWordFill: false }).lyricWordFill && !normalizeSettings({}).lyricWordFill && normalizeSettings({ lyricWordFill: true }).lyricWordFill,
    "旧存档默认关闭，明确开启后保持开启");
  let saved = DEFAULT_SETTINGS;
  await act(async () => root.render(<I18nProvider><LyricsSettingsSection settings={saved} onSettingsChange={(value) => { saved = value; }} /></I18nProvider>));
  const row = [...document.querySelectorAll<HTMLElement>(".settings-row")].find((r) => r.querySelector("label")?.textContent === "逐字歌词填充");
  const toggle = row?.querySelector<HTMLInputElement>("[role='switch']");
  check(toggle?.checked === false, "音乐设置复用现有开关行，默认关闭");
  await act(async () => toggle?.click());
  check(saved.lyricWordFill === true, "设置开关传回明确开启值");
  const marqueeRow = [...document.querySelectorAll<HTMLElement>(".settings-row")].find((r) => r.querySelector("label")?.textContent === "歌词过长时滚动显示");
  const marqueeToggle = marqueeRow?.querySelector<HTMLInputElement>("[role='switch']");
  check(marqueeToggle?.checked === false && marqueeRow?.previousElementSibling === row, "超长歌词滚动开关紧邻逐字填充，默认关闭");
  await act(async () => marqueeToggle?.click());
  check(saved.lyricMarquee === true, "切换超长歌词滚动开关传回开启值");
  let widthPreviewRequests = 0;
  let openWidthSettings: (() => void) | undefined;
  const renderSettings = () => act(async () => root.render(<I18nProvider><LyricsSettingsSection settings={saved}
    onSettingsChange={(value) => { saved = value; }} onWidthPreview={() => { widthPreviewRequests += 1; }}
    onOpenWidthSettings={openWidthSettings} /></I18nProvider>));
  await renderSettings();
  const slider = document.querySelector<HTMLInputElement>(".settings-slider")!;
  check(slider.min === "280" && slider.max === "340" && document.querySelector(".settings-slider__value")?.textContent === "默认",
    "歌词滑块沿用自适应宽度上下限，默认沿用原有宽度");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "320");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await renderSettings();
  check(saved.collapsedLyricsWidth === 320 && widthPreviewRequests === 1 && !document.querySelector(".island-preview__island"),
    "拖动滑块时保存变化并预览顶部小岛，设置页不渲染示意岛");
  await act(async () => document.querySelector<HTMLButtonElement>(".settings-slider__reset")!.click());
  check(saved.collapsedLyricsWidth === null && Number(widthPreviewRequests) === 2, "重置宽度恢复默认计算并预览顶部小岛");
  let openedWidthSettings = false;
  openWidthSettings = () => { openedWidthSettings = true; };
  await renderSettings();
  await act(async () => document.querySelector<HTMLButtonElement>(".settings-link-button")!.click());
  check(openedWidthSettings && !document.querySelector(".settings-slider"), "在内嵌设置中可打开独立设置窗口调节宽度");
  saved = { ...saved, collapsedAutoWidth: false };
  await renderSettings();
  check(!document.querySelector(".settings-slider, .settings-link-button"), "手动宽度模式隐藏歌词宽度调节入口");

  // Collapsed lyric marquee: off keeps ellipsis, on scrolls only overflowing lines, pauses cleanly, and coexists with word fill.
  const fixture = document.getElementById("fixture")!;
  const track = () => document.querySelector<HTMLElement>(".collapsed-lyric__track")!;
  await render({ positionMs: 14_500, playbackStatus: "playing", updatedAt: Date.now() }, true, false, 0, false); await tick();
  check(!text().classList.contains("collapsed-lyric--scrolling") && getComputedStyle(text()).textOverflow === "ellipsis",
    "关闭滚动开关时，超长歌词保持省略截断不滚动");
  await render({ positionMs: 14_500, playbackStatus: "playing", updatedAt: Date.now() }, true, true, 0, true); await tick();
  const longWord = words()[0];
  check(text().classList.contains("collapsed-lyric--scrolling") && track().classList.contains("collapsed-lyric__track--scrolling"),
    "开启滚动开关后，超长行带滚动类名与动画");
  check(Number.parseFloat(track().style.getPropertyValue("--lyric-scroll-x")) < -50 && Number.parseFloat(track().style.getPropertyValue("--lyric-scroll-duration")) > 0,
    "超长行写入负向滚动距离与正向动画时长");
  check(getComputedStyle(text()).maskImage === "none" && (reduced ? getComputedStyle(track()).animationName === "none"
    : getComputedStyle(track()).animationName === "collapsed-lyric-scroll"),
  "正常模式下超长行启用平移动画、两端不加渐隐，减少动态效果时不滚动");
  await act(async () => { longWord.dispatchEvent(new AnimationEvent("animationend", { animationName: "collapsed-lyric-word-fill", bubbles: true })); });
  check(track().classList.contains("collapsed-lyric__track--scrolling") && words()[0] === longWord,
    "逐字填色动画结束事件不会打断或重置滚动与逐字节点");
  await render({ positionMs: 14_500, playbackStatus: "paused", updatedAt: Date.now() }, true, true, 0, true); await tick();
  check(text().classList.contains("collapsed-lyric--paused") && track().style.animationPlayState === "paused",
    "暂停播放时同步暂停滚动");
  await render({ positionMs: 9500, playbackStatus: "playing", updatedAt: Date.now() }, true, false, 0, true); await tick();
  check(!text().classList.contains("collapsed-lyric--scrolling"), "短歌词行保持静止，不加滚动类名");
  // Narrowing the island or scaling font triggers ResizeObserver re-measurement.
  fixture.style.width = "36px";
  await tick();
  check(text().classList.contains("collapsed-lyric--scrolling"), "岛屿变窄后重新测量，原本放得下的短行开始滚动");
  fixture.style.width = "56px";
  await tick();
  check(!text().classList.contains("collapsed-lyric--scrolling"), "岛屿变宽恢复后停止滚动");
  fixture.style.setProperty("--island-font-scale", "1.2");
  await tick();
  check(text().classList.contains("collapsed-lyric--scrolling"), "字号放大导致溢出后重新测量并开始滚动");
  fixture.style.removeProperty("--island-font-scale");
  fixture.style.width = "260px";
  await tick();
  check(!text().classList.contains("collapsed-lyric--scrolling"), "恢复默认字号与宽度后停止滚动");
  // Untimed fallback (long title · artist) scrolls once and rests on its tail: no repeat.
  await act(async () => {
    root.render(<StrictMode><CollapsedLyric active lines={null}
      mediaState={{ ...base, title: "这是一首没有同步歌词的超长曲目名称用于验证兜底标题滚动一次后停在开头", artist: "超长演奏乐团", playbackStatus: "playing", updatedAt: Date.now() }}
      lyricsSettings={{ lyricsFolder: "", lyricsOnline: false, lyricsOffsetMs: 0, lyricMarquee: true }} /></StrictMode>);
  });
  await tick();
  check(text().classList.contains("collapsed-lyric--scrolling") && track().classList.contains("collapsed-lyric__track--scrolling"),
    "无时间信息的超长歌名兜底文字开启滚动");
  await act(async () => { track().dispatchEvent(new AnimationEvent("animationend", { animationName: "collapsed-lyric-scroll", bubbles: true })); });
  check(track().classList.contains("collapsed-lyric__track--scrolling") && !track().classList.contains("collapsed-lyric__track--returning"),
    "兜底文字滚到行尾后停在行尾，不回到开头重复滚动");

  const translated = parseLrc("[00:01.00]短句\n[00:12.00]下一句");
  translated[0].translation = "A long translated line that overflows the narrow collapsed island.";
  async function renderTranslation(enabled: boolean, playing: boolean) {
    await act(async () => root.render(<CollapsedLyric active lines={translated}
      mediaState={{ ...base, positionMs: 2000, updatedAt: Date.now(), playbackStatus: playing ? "playing" : "paused" }}
      lyricsSettings={{ lyricsFolder: "", lyricsOnline: false, lyricsOffsetMs: 0,
        collapsedAdditionalLyrics: true, lyricMarquee: enabled }} />));
    await tick();
  }
  await renderTranslation(true, true);
  const translation = () => document.querySelector<HTMLElement>(".collapsed-lyric--additional")!;
  check(!text().classList.contains("collapsed-lyric--scrolling") && translation().classList.contains("collapsed-lyric--scrolling"),
    "双行分别测量，短原文静止而长翻译复用 main 的滚动");
  const translationTrack = translation().querySelector<HTMLElement>(".collapsed-lyric__track")!;
  check(translationTrack.classList.contains("collapsed-lyric__track--scrolling")
    && translationTrack.style.getPropertyValue("--lyric-scroll-delay") === "1000ms"
    && (reduced || getComputedStyle(translationTrack).animationName === "collapsed-lyric-scroll"),
    "翻译使用 main 的首停时间和 CSS 动画");
  await renderTranslation(true, false);
  check(translation().classList.contains("collapsed-lyric--paused")
    && translation().querySelector<HTMLElement>(".collapsed-lyric__track")!.style.animationPlayState === "paused",
    "双行翻译随暂停停止滚动");
  await renderTranslation(false, true);
  check(!translation().classList.contains("collapsed-lyric--scrolling")
    && getComputedStyle(translation()).textOverflow === "ellipsis", "main 的滚动开关同时控制翻译");

  results.dataset.result = "passed"; results.textContent = passed.join("\n");
} catch (error) {
  results.dataset.result = "failed"; results.textContent = `${passed.join("\n")}\nFAIL ${String(error)}`;
} finally {
  if (!preview) await act(async () => root.unmount());
}
