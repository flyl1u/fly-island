import "../../src/styles/tokens.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { CollapsedLyric } from "../../src/features/media/CollapsedLyric";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { setLyricsRetryDelaysForTest, useLyrics } from "../../src/features/media/lyrics/useLyrics";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const root = createRoot(document.getElementById("fixture")!);
const results = document.getElementById("results")!;
const passed: string[] = [];
const originalNow = Date.now;
let now = originalNow();
Date.now = () => now;
const anchor = now;
let finish: ((value: unknown) => void) | undefined;
let finishLx: ((value: unknown) => void) | undefined;
let finishSlow: ((value: unknown) => void) | undefined;
let finishOnline: ((value: unknown) => void) | undefined;
let retryReady = false;
let probeNotFound = false;
let probeFailed = false;
const checkedAt = new Map<string, number[]>();
const calls: string[] = [];
const fallbacks: { title: string; at: number }[] = [];
const localCalls: string[] = [];
const visitFallbacks: ((value: unknown) => void)[] = [];
const lrc = "[00:01.00]first\n[00:05.00]second\n[00:09.00]third";
setLyricsRetryDelaysForTest([40, 80]);
mockIPC((command, payload) => {
  if (command !== "get_lyrics") return null;
  const { title, durationMs, lxEnabled, lxFallback, trackId } = (payload as { query: { title: string; durationMs?: number; lxEnabled?: boolean; lxFallback?: boolean; trackId?: string } }).query;
  calls.push(title);
  if (title === "lx-race" && calls.filter((value) => value === title).length === 1) return new Promise((resolve) => { finishLx = resolve; });
  if (lxFallback) {
    fallbacks.push({ title, at: performance.now() });
    if (title === "lx-visit-fallback") return new Promise(resolve => { visitFallbacks.push(resolve); });
    if (title === "lx-miss") return null;
    if (title === "lx-online-wait" || title === "lx-online-late") return new Promise(resolve => { finishOnline = resolve; });
    return { lrc };
  }
  if (lxEnabled) localCalls.push(title);
  if (title === "lx-api-down" || title === "lx-visit-fallback") return Promise.reject(new Error("LX connection refused"));
  if (title === "lx-toggle-off") return null;
  if (title === "same-recording-title") return { lrc: `[00:01.00]${trackId}` };
  if (title === "lx-online-without-local") return lxEnabled ? null : { lrc };
  checkedAt.set(title, [...(checkedAt.get(title) ?? []), performance.now()]);
  if (title === "lx-slow") return new Promise(resolve => { finishSlow = resolve; });
  if ((title === "lx-miss" && !retryReady) || title === "lx-online-wait" || title === "lx-online-late") return null;
  if (title === "lx-delayed" && performance.now() - checkedAt.get(title)![0] < 1800) return null;
  if (title === "lx-loading" && calls.filter((value) => value === title).length === 1) return null;
  if (title === "lx-empty" || title === "lx-cancelled" || title === "lx-offline") return null;
  if (title === "late") return new Promise((resolve) => { finish = resolve; });
  if (title === "not-found") return null;
  if (title === "miss-then-duration") return durationMs === 240_000 ? { source: "qqmusic", lrc } : null;
  if (title === "flaky-recover") return calls.filter((value) => value === title).length === 1 ? Promise.reject(new Error("transient")) : { source: "qqmusic", lrc };
  if (title === "failed-always" || title === "failed-cancel") return Promise.reject(new Error("lookup failed fixture"));
  return { source: title.startsWith("lx-") ? "lxmusic" : "lrclib", lrc, translation: title.endsWith("translated") ? "[00:01.00]译一\n[00:05.00]译二\n[00:09.00]译三" : null };
});
async function render(title: string, active: boolean, durationMs = 0, lx = false, additional = false) {
  await act(async () => {
    root.render(<StrictMode><CollapsedLyric active={active}
      mediaState={{ ...DEFAULT_MEDIA_STATE, title, artist: "artist", available: true, playbackStatus: "playing",
        durationMs, positionMs: 0, updatedAt: anchor, sourceApp: lx ? "cn.toside.music.desktop.netease" : null }}
      lyricsSettings={{ lyricsFolder: "", lyricsOnline: true, lyricsOffsetMs: 0, lyricsLxEnabled: lx, collapsedAdditionalLyrics: additional }} /></StrictMode>);
  });
}
function Probe({ title, trackId, lxEnabled, online }: { title: string; trackId?: string; lxEnabled: boolean; online: boolean }) {
  const result = useLyrics({ ...DEFAULT_MEDIA_STATE, title, trackId, artist: "artist", sourceApp: "cn.toside.music.desktop.netease" },
    { lyricsFolder: "", lyricsOnline: online, lyricsLxEnabled: lxEnabled });
  probeNotFound = result.notFound;
  probeFailed = result.failed;
  return <span>{result.lines?.[0]?.text ?? "loading"}</span>;
}
async function probe(title: string, waitMs = 0, trackId?: string, lxEnabled = true, online = true) {
  await act(async () => root.render(<Probe title={title} trackId={trackId} lxEnabled={lxEnabled} online={online} />));
  if (waitMs) await act(async () => { await new Promise(resolve => setTimeout(resolve, waitMs)); });
}
function check(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
  passed.push(`PASS ${message}`);
}
const text = () => document.querySelector(".collapsed-lyric")?.textContent;
try {
  await render("prefetched", false);
  check(calls.length === 1, "展开且未进入音乐页时预取，StrictMode 不重复请求");
  now += 6100;
  await render("prefetched", true, 60_000);
  check(text() === "second" && calls.length === 1, "收起立即按已流逝时间显示正确句子，0 时长变真实时长不重查");
  await render("late", true);
  now += 3000;
  await act(async () => { finish?.({ lrc }); });
  check(text() === "third", "歌词迟到时读取当前时间，不退回歌名或旧句");
  await render("not-found", false);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 160)); });
  await render("prefetched", false);
  await render("not-found", true);
  check(calls.filter((title) => title === "not-found").length === 1, "权威空结果 60 秒内复用且不自动轮询");
  now += 60_001;
  await render("prefetched", false);
  await render("not-found", false);
  check(calls.filter((title) => title === "not-found").length === 2, "权威空结果缓存过期后可重查");
  await render("miss-then-duration", true, 0);
  check(calls.filter((title) => title === "miss-then-duration").length === 1 && text() !== "third", "初始 0 时长未命中时保持空状态");
  await render("miss-then-duration", true, 240_000);
  check(calls.filter((title) => title === "miss-then-duration").length === 2 && text() === "third", "空结果在真实时长到达后自动重查一次并恢复歌词");
  await render("flaky-recover", true);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)); });
  check(calls.filter((title) => title === "flaky-recover").length === 2 && text() === "third", "停留同一首歌时瞬态失败按退避自动重试并恢复");
  await probe("failed-always", 260, undefined, false, true);
  const failedCalls = calls.filter((title) => title === "failed-always").length;
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 180)); });
  check(failedCalls === 3 && calls.filter((title) => title === "failed-always").length === 3 && probeFailed && !probeNotFound,
    "瞬态失败达重试上限后停止请求并暴露失败状态");
  await render("failed-cancel", true);
  await render("prefetched", true);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 160)); });
  check(calls.filter((title) => title === "failed-cancel").length === 1, "切歌立即取消上一首歌待触发的退避重试定时器");
  await render("lx-loading", true, 0, true);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
  check(calls.filter((title) => title === "lx-loading").length === 2 && text() === "third", "LX 空结果自动重试，歌词加载后显示");
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
  check(calls.filter((title) => title === "lx-loading").length === 2, "LX 查询成功后停止重试");
  await render("prefetched", true);
  await render("lx-loading", true, 0, true);
  check(calls.filter((title) => title === "lx-loading").length === 3, "切走后重返 LX 歌曲重新读取本机歌词，不复用成功缓存");
  await render("lx-race", true, 0, true);
  await render("prefetched", true);
  await render("lx-race", true, 0, true);
  check(calls.filter((title) => title === "lx-race").length === 2 && text() === "third", "快速切走再切回，不复用旧访问的在途请求");
  await act(async () => { finishLx?.({ source: "lxmusic", lrc: "[00:01.00]stale" }); });
  check(text() === "third", "旧访问迟到的歌词不会覆盖当前结果或缓存");
  await render("lx-cancelled", true, 0, true);
  await render("prefetched", true);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
  check(calls.filter((title) => title === "lx-cancelled").length === 1, "切歌取消旧歌的重试");
  const started = performance.now();
  await render("lx-empty", true, 0, true);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 4500)); });
  check((checkedAt.get("lx-empty")?.length ?? 0) > 3 && text() === "third", "LX 在四秒期限内持续检查，然后回退在线来源");
  check(fallbacks.length === 1 && fallbacks[0].at - started >= 3900 && fallbacks[0].at - started < 4500, "LX 约四秒超时后才查询在线源，取消的歌曲不回退");
  const checksAfterTimeout = checkedAt.get("lx-empty")!.length;
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)); });
  check(checkedAt.get("lx-empty")!.length === checksAfterTimeout, "到期后停止本地检查");
  const intervals = checkedAt.get("lx-empty")!;
  check(intervals[1] - intervals[0] >= 130 && intervals[1] - intervals[0] < 500, "空结果后约每150毫秒检查一次");
  await render("lx-delayed", true, 0, true);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2400)); });
  check((checkedAt.get("lx-delayed")?.length ?? 0) > 3 && text() === "third" && fallbacks.length === 1,
    "一秒多以后才就绪的本机歌词仍能取得，不受固定三次限制");
  const delayedCount = checkedAt.get("lx-delayed")!.length;
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)); });
  check(checkedAt.get("lx-delayed")!.length === delayedCount, "本机歌词就绪后立即停止检查");
  const slowStarted = performance.now();
  await render("lx-slow", true, 0, true);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 4300)); });
  check(fallbacks.length === 2 && fallbacks[1].title === "lx-slow"
    && fallbacks[1].at - slowStarted >= 3900 && fallbacks[1].at - slowStarted < 4300,
    "单次本机请求未结束也不会延长四秒总期限");
  await act(async () => { finishSlow?.({ source: "lxmusic", lrc: "[00:01.00]stale" }); });
  check(text() === "third", "超时后迟到的本地结果不覆盖在线结果");
  await render("prefetched", true);
  await render("lx-slow", true, 0, true);
  check(text() !== "third", "切回歌曲时在线成功缓存也不能跳过本机等待");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 4200)); });
  check(text() === "third", "迟到的本地结果也不污染成功缓存");
  await act(async () => {
    root.render(<CollapsedLyric active mediaState={{ ...DEFAULT_MEDIA_STATE, title: "lx-offline", sourceApp: "cn.toside.music.desktop.netease" }}
      lyricsSettings={{ lyricsFolder: "", lyricsOnline: false, lyricsChinese: false, lyricsLxEnabled: true, lyricsOffsetMs: 0 }} />);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 4500)); });
  check(calls.filter((title) => title === "lx-offline").length > 3 && fallbacks.length === 2, "关闭在线查找时持续检查至超时，也不访问在线来源");
  now = anchor + 6000;
  await render("online-translated", true, 0, false, true);
  check(text() === "second" && document.querySelector(".collapsed-lyric--additional")?.textContent === "译二", "在线源原文和翻译按同一时间轴显示双行");
  const lyricBox = document.querySelector<HTMLElement>(".collapsed-lyrics")!;
  lyricBox.style.width = "80px";
  lyricBox.style.setProperty("--island-font-scale", "1.2");
  check(lyricBox.getBoundingClientRect().height <= 26, "窄宽度与放大字体下双行仍适合最矮的收起岛");
  await render("online-translated", true);
  check(!document.querySelector(".collapsed-lyric--additional"), "关闭附加歌词后恢复单行");
  await render("lx-translated", true, 0, true, true);
  check(document.querySelector(".collapsed-lyric--additional")?.textContent === "译二", "LX 来源同样显示对应翻译");
  await render("prefetched", true, 0, false, true);
  check(!document.querySelector(".collapsed-lyric--additional"), "没有翻译时不显示空第二行或下一句原文");
  await probe("lx-miss", 30);
  check(!probeNotFound && document.getElementById("fixture")!.textContent === "loading",
    "本机第一次空结果不提前宣告未找到");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 4200)); });
  check(probeNotFound, "本机等待和在线查找均结束后才宣告未找到");
  const misses = checkedAt.get("lx-miss")!.length;
  await probe("probe-ready", 20);
  retryReady = true;
  await probe("lx-miss", 30);
  check(checkedAt.get("lx-miss")!.length > misses && !probeNotFound
    && document.getElementById("fixture")!.textContent === "first", "切回歌曲时本机就绪可覆盖旧的在线失败缓存");
  await probe("probe-ready", 20);
  retryReady = false;
  const onlineMissCalls = fallbacks.filter(item => item.title === "lx-miss").length;
  await probe("lx-miss", 30);
  check(!probeNotFound, "旧的在线失败缓存不影响新一轮等待状态");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 4200)); });
  check(probeNotFound && fallbacks.filter(item => item.title === "lx-miss").length === onlineMissCalls,
    "只有本机四秒等待结束后才复用在线失败缓存，避免重复联网");
  await probe("lx-online-wait", 4200);
  check(!probeNotFound, "在线来源仍在查询时保持加载状态");
  await act(async () => { finishOnline?.(null); });
  check(probeNotFound, "在线来源也返回空结果后才进入未找到状态");
  const finishedCount = calls.filter(title => title === "lx-online-wait").length;
  await probe("lx-online-wait", 30);
  check(probeNotFound && calls.filter(title => title === "lx-online-wait").length === finishedCount,
    "同一歌曲访问中的终态可复用，不重复启动等待");
  await probe("lx-online-late", 4200);
  check(!probeNotFound, "在线请求未完成时仍保持等待状态");
  await probe("probe-ready", 20);
  await act(async () => { finishOnline?.({ lrc: "[00:01.00]stale" }); });
  check(!probeNotFound && document.getElementById("fixture")!.textContent === "first",
    "切歌后旧在线请求迟到，不改变新歌曲的状态或歌词");
  await probe("lx-online-without-local", 30, undefined, false);
  check(!localCalls.includes("lx-online-without-local") && document.getElementById("fixture")!.textContent === "first",
    "未开启 LX 本机读取时可直接查在线歌词，不发起本机请求");
  await probe("lx-disabled", 200, undefined, false, false);
  check(!calls.includes("lx-disabled"), "两个来源都关闭时不调用歌词命令");
  await probe("lx-api-down", 220);
  check(localCalls.filter(title => title === "lx-api-down").length === 1 && fallbacks.some(item => item.title === "lx-api-down")
    && document.getElementById("fixture")!.textContent === "first", "本机连接失败后直接回退，不继续探测端口");
  await probe("lx-toggle-off", 0, undefined, true, false);
  await probe("lx-toggle-off", 220, undefined, false, false);
  check(localCalls.filter(title => title === "lx-toggle-off").length === 1, "关闭 LX 本机读取取消同一首歌后续重试");
  await probe("lx-visit-fallback");
  await probe("probe-ready");
  await probe("lx-visit-fallback");
  check(visitFallbacks.length === 2, "切回同一首歌不会接管旧访问尚未完成的在线回退");
  await act(async () => { visitFallbacks[0]({ lrc: "[00:01.00]stale" }); });
  check(document.getElementById("fixture")!.textContent === "loading", "旧在线响应不影响当前访问的等待状态");
  await act(async () => { visitFallbacks[1]({ lrc }); });
  check(document.getElementById("fixture")!.textContent === "first", "当前访问的在线回退成功显示歌词");
  await probe("same-recording-title", 0, "recording-a");
  await probe("same-recording-title", 0, "recording-b");
  await probe("same-recording-title", 0, "recording-a");
  check(localCalls.filter(title => title === "same-recording-title").length === 3
    && document.getElementById("fixture")!.textContent === "recording-a", "同名录音切换时按歌曲 ID 隔离本机访问");
  results.dataset.result = "passed";
  results.textContent = passed.join("\n");
} catch (error) {
  results.dataset.result = "failed";
  results.textContent = `${passed.join("\n")}\nFAIL ${String(error)}`;
} finally {
  setLyricsRetryDelaysForTest();
  await act(async () => root.unmount());
  Date.now = originalNow;
}
