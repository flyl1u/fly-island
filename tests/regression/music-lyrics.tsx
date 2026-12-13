// pnpm dev, then open /tests/regression/music-lyrics.html. Renders the music page with get_lyrics
// mocked at the page's real size (520 x 234, on the island's black): with lyrics a compact head and
// three lines that follow the position and the offset; without them a large cover; the progress bar
// with elapsed and remaining time above the transport, read-only or dragged to seek; the page with nothing playing.
import "../../src/styles/tokens.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import type { MediaState } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { MusicPlayerPanel } from "../../src/features/media/MusicPlayerPanel";
import { MediaCompatibilitySection } from "../../src/features/media/MediaCompatibilitySection";
import { setLyricsRetryDelaysForTest } from "../../src/features/media/lyrics/useLyrics";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem("fly-island-locale", "zh-CN");
localStorage.removeItem("fly-island-media-diagnostics-dismissed");
const LRC = [
  "[ar:周杰伦]",
  "[00:01.00]故事的小黄花",
  "[00:05.00]从出生那年就飘着",
  "[00:09.00]童年的荡秋千 随记忆一直晃到现在 这一句特别特别长长到一行放不下需要省略号来收尾才行",
  "[00:13.00]",
  "[00:15.00]刮风这天",
].join("\n");
// A plain gradient cover, so the page shows the artwork and the tint it gives the card.
const COVER = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#f2a65a"/><stop offset="1" stop-color="#6a4c93"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>')}`;
const queries: Array<Record<string, unknown>> = [];
const diagnosticPlayers = [
  { sourceAppId: "cloudmusic.exe", label: "网易云音乐", status: "neteaseNeedsPlugin" },
  { sourceAppId: "QQMusic.exe", label: "QQ 音乐", status: "needsUpdate" },
  { sourceAppId: "KuGou.exe", label: "酷狗", status: "smtcOff" },
  { sourceAppId: "other.exe", label: "Other", status: "noTimeline" },
  { sourceAppId: "healthy.exe", label: "Healthy", status: "ok" },
].map((player) => ({ ...player, hasSession: player.status !== "smtcOff", hasTimeline: player.status === "ok", hasPluginTrackId: false,
  exePath: null, directory: null, version: null, neteasePluginState: null }));
const closes: boolean[] = [];
let finishInstall: ((value: { keptForeignLoader: boolean; preservedFiles: string[] }) => void) | undefined;
let failInstall: ((error: unknown) => void) | undefined;
let retryTrackAttempts = 0;
setLyricsRetryDelaysForTest([20]);
mockIPC((command, payload) => {
  if (command === "netease_plugin_status") return { state: "none", supported: true, tested: true, version: "3.1.41", arch: "x64", installDir: "D:\\CloudMusic", running: false, legacyInfLink: false, pluginDir: "C:\\betterncm\\plugins" };
  if (command === "install_netease_plugin") return new Promise((resolve, reject) => { finishInstall = resolve; failInstall = reject; });
  if (command === "uninstall_netease_plugin") return { keptForeignLoader: false, preservedFiles: [] };
  if (command === "get_media_diagnostics") return { players: diagnosticPlayers };
  if (command === "close_netease") { closes.push((payload as { relaunch: boolean }).relaunch); return null; }
  if (command === "plugin:event|listen") return 1;
  if (command === "plugin:event|unlisten") return null;
  if (command !== "get_lyrics") return null;
  const query = (payload as { query: Record<string, unknown> }).query;
  queries.push(query);
  if (query.title === "Yesterday") return { source: "kugou", lrc: ["[00:01.00]Oh I believe", "[00:05.00]in yesterday"].join("\n"), translation: "[00:01.00]哦 我相信" };
  // NetEase Cloud Music reports no length; the lyrics source lists one.
  if (query.title === "玻璃") return { source: "netease", lrc: "[00:01.00]把手机放在耳边", durationMs: 240_000 };
  if (query.title === "Believe") return { source: "kugou", lrc: "[00:01.00]<00:01.00>Oh <00:01.30>I <00:01.70>believe<00:03.00>\n[00:04.00]in yesterday" };
  if (query.title === "重试测试") return ++retryTrackAttempts <= 2 ? Promise.reject(new Error("transient")) : { source: "qqmusic", lrc: LRC, durationMs: 269_000 };
  return query.title === "晴天" ? { source: "lrclib", lrc: LRC, durationMs: 269_000 } : null;
});

const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
const messages: string[] = [];
const root = createRoot(fixture);
const ONLINE = { lyricsFolder: "", lyricsOnline: true, lyricsOffsetMs: 0, lyricWordFill: true };
let settingsOpened = 0;
const seeks: number[] = [];
const calibrations: number[] = [];

function track(title: string, positionMs: number, playing = false): MediaState {
  return {
    ...DEFAULT_MEDIA_STATE, available: true, title, artist: "周杰伦", album: "叶惠美", thumbnail: COVER,
    durationMs: 269_000, positionMs, updatedAt: Date.now(), playbackStatus: playing ? "playing" : "paused",
  };
}

async function render(
  mediaState: MediaState,
  lyricsSettings: Omit<typeof ONLINE, "lyricWordFill"> & { lyricWordFill?: boolean } = ONLINE,
  waitMs = 60,
) {
  await act(async () => {
    root.render(
      <StrictMode><I18nProvider>
        <MusicPlayerPanel mediaState={mediaState} isTrackChanging={false} commandError={null} onOpenSettings={() => { settingsOpened += 1; }}
          onPlayPause={() => {}} onNext={() => {}} onPrevious={() => {}} onSeek={(positionMs) => seeks.push(positionMs)}
          onCalibrate={(positionMs) => calibrations.push(positionMs)} lyricsSettings={lyricsSettings} />
      </I18nProvider></StrictMode>,
    );
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  });
}

function check(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
}

const view = () => document.querySelector<HTMLElement>(".lyrics-view");
const visibleRows = () => [...document.querySelectorAll<HTMLElement>(".lyrics-view__line:not([data-lyric-offscreen])")];
const lines = () => visibleRows().map((line) => line.textContent);
const matrixOf = (element: HTMLElement) => new DOMMatrixReadOnly(getComputedStyle(element).transform);
const translateYOf = (element: HTMLElement) => matrixOf(element).m42;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const settle = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
// Layout size: a paused cover is drawn a little smaller (scale), which getBoundingClientRect includes.
const artSize = () => document.querySelector<HTMLElement>(".music-player__artwork")!.offsetWidth;
const box = (selector: string) => document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();

// ?view=idle shows the page with nothing playing, for a look by eye.
if (new URLSearchParams(location.search).get("view") === "diagnostic") {
  await render({ ...track("晴天", 6000), sourceApp: new URLSearchParams(location.search).get("player") === "netease" ? "cloudmusic.exe" : "QQMusic.exe", durationMs: 0, hasTimeline: false });
  results.remove();
} else if (new URLSearchParams(location.search).get("view") === "idle") {
  await render({ ...DEFAULT_MEDIA_STATE, updatedAt: Date.now() });
  results.remove();
} else try {
  await render(track("晴天", 6000));
  await settle(450);
  check(view() && document.querySelector(".music-player--lyrics") && artSize() === 52,
    "找到歌词时封面缩小到歌名旁边，歌词占据中间");
  const times = () => [...document.querySelectorAll<HTMLElement>(".music-progress__time")].map((time) => time.textContent);
  check(times().join("|") === "0:06|−4:23" && document.querySelector<HTMLElement>(".music-progress")!.style.getPropertyValue("--music-progress") === "2.23%",
    "进度条下面左边是已播放时间、右边是剩余时间，填充比例跟随进度");
  check(lines().join("|") === "故事的小黄花|从出生那年就飘着|童年的荡秋千 随记忆一直晃到现在 这一句特别特别长长到一行放不下需要省略号来收尾才行", "当前句在中间，上一句和下一句在两边");
  const query = queries[queries.length - 1];
  check(query.title === "晴天" && query.artist === "周杰伦" && query.album === "叶惠美" && query.durationMs === 269_000 && query.online === true, "按歌名、歌手、专辑和时长查找");
  const current = document.querySelector<HTMLElement>(".lyrics-view__line--current")!;
  const side = document.querySelector<HTMLElement>(".lyrics-view__line--side:not([data-lyric-offscreen])")!;
  check(
    getComputedStyle(current).fontSize === "18px"
    && Math.abs(matrixOf(current).a - 1) < 0.01
    && getComputedStyle(current).fontWeight === "600"
    && getComputedStyle(side).fontSize === "13px"
    && getComputedStyle(side).fontWeight === "400"
    && Math.abs(matrixOf(side).a - 1) < 0.01
    && getComputedStyle(current).color !== getComputedStyle(side).color,
    "当前句更大更亮，旁边歌词按实际字号渲染",
  );
  const lyricsBox = box(".lyrics-view");
  const page = box(".music-player");
  check(getComputedStyle(current).textAlign === "center" && Math.abs((lyricsBox.left + lyricsBox.right) / 2 - (page.left + page.right) / 2) < 1,
    "歌词居中，和进度条、播放控制在同一条中线上");
  const fill = () => getComputedStyle(document.querySelector(".music-progress__fill")!).backgroundColor;
  check(fill() !== "rgb(236, 236, 242)", "进度条用封面的颜色");

  const nextLine = visibleRows()[2];
  const startCurrentY = translateYOf(current);
  const nextCenter = nextLine.getBoundingClientRect().top + nextLine.getBoundingClientRect().height / 2;
  await render(track("晴天", 10_000), ONLINE, 0);
  const long = document.querySelector<HTMLElement>(".lyrics-view__line--current")!;
  check(long === nextLine && visibleRows()[0] === current, "换句时下一句向上滑到中间，当前句滑到上一行");
  await settle(100);
  const midCurrentY = translateYOf(current);
  const midNextY = translateYOf(long);
  check(
    current.isConnected && visibleRows()[0] === current
    && (reducedMotion ? Math.abs(midCurrentY + 23) < 0.5 : midCurrentY < startCurrentY - 1 && midCurrentY > -22.5 && midNextY > 0.5 && midNextY < 22.5),
    "换句后约 100ms 原当前行保持同一节点且 translateY 处于起点与终点之间",
  );
  await settle(400);
  check(Math.abs(translateYOf(current) + 23) < 0.5 && Math.abs(translateYOf(long)) < 0.5, "换句约 500ms 后到达终点位置");
  const currentCenter = long.getBoundingClientRect().top + long.getBoundingClientRect().height / 2;
  check(nextCenter - currentCenter > 20, "展开歌词页中的下一句沿同一列向上移动一行");
  check(long.scrollWidth > long.clientWidth && fixture.scrollWidth <= fixture.clientWidth, "长句单行省略，不撑宽页面");
  const card = box(".music-player");
  check(box(".music-player__head").bottom <= box(".music-player__lyrics").top && box(".music-player__lyrics").bottom <= box(".music-progress").top &&
    box(".music-progress").bottom <= box(".music-player__controls").top && Math.abs(box(".music-player__controls").bottom - (card.bottom + 8)) < 0.5 && card.height <= 234.5,
    "歌名、歌词、进度条、播放按钮从上到下排好，播放按钮下移 8px 用掉岛的部分底部留白");
  check(box(".music-player__artwork").right <= box(".music-player__meta").left, "封面在左，歌名和歌手在右");

  // Jump across 3 lines (index 1 -> 4): snap directly into place without long-distance flight.
  await render(track("晴天", 6000));
  await settle(400);
  await render(track("晴天", 16_000), ONLINE, 0);
  await settle(50);
  const jumpedLines = [...document.querySelectorAll<HTMLElement>(".lyrics-view__line")];
  check(
    lines()[1] === "刮风这天"
    && jumpedLines.every((line) => line.getAnimations().every((anim) => !(anim instanceof CSSTransition && anim.transitionProperty === "transform")))
    && jumpedLines.every((line) => Math.abs(translateYOf(line) - Number(line.style.getPropertyValue("--lyrics-slot")) * 23) < 0.5),
    "跨 3 行跳转时直接到位，没有元素处于长距离位移动画中",
  );

  await render(track("晴天", 13_500));
  check(lines()[1] === "♪", "间奏的空行显示音符");
  await render(track("晴天", 500));
  check(lines().join("|") === "|♪|故事的小黄花", "前奏时中间显示音符，第一句在下面等着");

  await render(track("晴天", 6000), { ...ONLINE, lyricsOffsetMs: 2000 });
  check(lines()[1] === "故事的小黄花", "推后 2 秒时仍显示上一句");
  await render(track("晴天", 4500, true));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
  check(lines()[1] === "从出生那年就飘着", "播放时在两次读取之间按时间往下走");

  const before = queries.length;
  await render(track("七里香", 6000));
  await settle(450);
  check(!view() && !document.querySelector(".music-player--lyrics") && artSize() === 112 && queries.length === before + 1,
    "找不到歌词时封面变大，占据歌词的位置");
  const hint = () => document.querySelector<HTMLButtonElement>(".music-player__lyrics-hint");
  const panel = box(".music-player");
  check(hint()?.textContent === "没找到歌词 · 试试酷狗和网易云" && hint()!.getBoundingClientRect().left >= panel.left && hint()!.getBoundingClientRect().right <= panel.right,
    "中文歌只查了 LRCLIB 没找到时，歌手下面提示可以开启酷狗和网易云");
  settingsOpened = 0;
  await act(async () => hint()!.click());
  check(settingsOpened === 1, "点提示打开音乐设置");
  await render(track("稻香", 6000), { lyricsFolder: "", lyricsOnline: false, lyricsOffsetMs: 0 });
  check(!view() && queries.length === before + 1, "没设歌词文件夹也没开在线查找时不去查");
  check(!hint(), "没开在线查找时不提示");
  await render(track("七里香", 6000), { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  check(!view() && !hint(), "已经开着酷狗和网易云还找不到时不提示");
  await render(track("重试测试", 6000), { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  await settle(120);
  const retryBtn = document.querySelector<HTMLButtonElement>(".music-player__lyrics-retry");
  check(retryBtn?.textContent === "歌词加载失败 · 点击重试" && retryBtn.getBoundingClientRect().right <= box(".music-player").right,
    "自动重试耗尽后在 detail 槽原地显示重试按钮");
  await act(async () => retryBtn!.click());
  await settle(80);
  check(view() && !document.querySelector(".music-player__lyrics-retry") && lines()[1] === "从出生那年就飘着",
    "点击原地重试按钮立即重查并恢复歌词");
  setLyricsRetryDelaysForTest();

  // A translation shows under its line; this song's own offset sits by the settings button.
  localStorage.removeItem("fly-island-lyrics-offsets");
  await render(track("Yesterday", 2000), { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  const yesterday = queries[queries.length - 1];
  check(yesterday.chinese === true && yesterday.trackId === null, "打开中文来源时一起查酷狗和网易云");
  check(lines().join("|") === "|Oh I believe|哦 我相信" && document.querySelector(".lyrics-view__line--translation"), "有翻译时，当前句下面显示翻译");
  const offsetButtons = [...document.querySelectorAll<HTMLButtonElement>(".lyrics-offset button")];
  check(offsetButtons.length === 3 && offsetButtons[1].textContent === "0s" && offsetButtons[1].disabled, "音乐页右上角有这首歌的提前、推后按钮");
  await act(async () => offsetButtons[2].click());
  await act(async () => offsetButtons[2].click());
  await act(async () => offsetButtons[2].click());
  check(offsetButtons[1].textContent === "+1.5s" && lines()[1] === "♪", "推后 1.5 秒后，2 秒时还没到第一句");
  check(JSON.parse(localStorage.getItem("fly-island-lyrics-offsets") ?? "{}")[Object.keys(JSON.parse(localStorage.getItem("fly-island-lyrics-offsets") ?? "{}"))[0]] === 1500, "这首歌的调整按歌存下来");
  await act(async () => offsetButtons[1].click());
  check(offsetButtons[1].textContent === "0s" && lines()[1] === "Oh I believe", "点中间的数字恢复为 0");
  localStorage.removeItem("fly-island-lyrics-offsets");

  // Word-timed lines (Kugou KRC, enhanced LRC) fill word by word.
  await render(track("Believe", 1500));
  const words = () => [...document.querySelectorAll<HTMLElement>(".lyrics-view__word")];
  const fillX = (word: HTMLElement) => getComputedStyle(word).maskPosition.split(" ")[0];
  check(words().map((word) => word.textContent).join("|") === "Oh |I |believe" && lines()[1] === "Oh I believe" && lines()[2] === "in yesterday",
    "逐字时间的歌词按字分开，整句文字不变");
  check(parseFloat(fillX(words()[0])) === 0 && fillX(words()[2]) === "100%" && fillX(words()[1]) !== fillX(words()[0]) && fillX(words()[1]) !== "100%",
    "唱过的字亮、正在唱的字亮到一半、没唱的字暗");
  check(words().every((word) => getComputedStyle(word).animationPlayState === "paused"), "暂停时逐字填充也停住");
  await render(track("Believe", 1500, true));
  check(words().every((word) => getComputedStyle(word).animationPlayState === "running"), "播放时逐字填充往前走");
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)); });
  check(fillX(words()[2]) !== "100%", "到点后下一个字开始变亮");
  await render(track("Believe", 4500));
  check(words().length === 0 && lines()[1] === "in yesterday", "没有逐字时间的句子照常整句显示");

  // Seeking: only when the player takes it (canSeek) and reports its own length.
  const hit = () => document.querySelector<HTMLElement>(".music-progress__hit")!;
  await render(track("晴天", 6000));
  check(hit().getAttribute("role") === "progressbar" && getComputedStyle(hit()).cursor !== "pointer" && !document.querySelector(".music-progress__knob"),
    "播放器不让跳转时进度条只读：没有手形光标和拖动圆点");
  await render({ ...track("晴天", 6000), canSeek: true });
  check(hit().getAttribute("role") === "slider" && getComputedStyle(hit()).cursor === "pointer" && document.querySelector(".music-progress__knob"),
    "播放器能跳转时进度条可以点、可以拖");
  const bar = hit().getBoundingClientRect();
  const pointer = (type: string, ratio: number) => act(async () => {
    hit().dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, clientX: bar.left + bar.width * ratio, clientY: bar.top + bar.height / 2 }));
  });
  seeks.length = 0;
  await pointer("pointerdown", 0.5);
  await pointer("pointermove", 0.75);
  check(times()[0] === "3:21" && document.querySelector(".music-progress--dragging") && document.querySelector(".music-progress--snap") && seeks.length === 0,
    "拖动时时间和填充跟着指针走，松手前不发跳转");
  await pointer("pointerup", 0.75);
  check(seeks.length === 1 && Math.abs(seeks[0] - 201_750) < 300 && !document.querySelector(".music-progress--dragging"), "松手时跳到指针所在的位置");
  await act(async () => { hit().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
  check(seeks[1] === 11_000, "键盘方向键前后跳 5 秒");
  await act(async () => document.querySelector<HTMLButtonElement>("button.lyrics-view__line--current")!.click());
  check(seeks[2] === 5000, "有时间线且可跳转时点歌词使用现有 seek");
  await render({ ...track("玻璃", 6000), durationMs: 0, canSeek: true }, { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  await settle(60);
  check(hit().getAttribute("role") === "progressbar", "时长借自歌词来源时不让跳转（播放器自己的时间线不可信）");

  await render({ ...track("电台", 0), durationMs: 0 });
  check(!document.querySelector(".music-progress"), "播放器和歌词都不知道时长时不显示进度条");
  await render({ ...track("玻璃", 60_000), durationMs: 0 }, { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  await settle(60);
  check(times().join("|") === "1:00|−3:00", "播放器不报告时长时，用歌词来源给的时长显示进度条");

  await render({ ...track("晴天", 6000), sourceApp: "healthy.exe" });
  await settle(400);
  const artworkWidth = box(".music-player__artwork").width;
  const untimed = { ...track("晴天", 6000), sourceApp: "cloudmusic.exe", hasTimeline: false, durationMs: 0, canSeek: true };
  await render(untimed);
  await settle(400);
  const notice = () => document.querySelector<HTMLElement>(".media-notice");
  check(notice()?.textContent?.includes("网易云需要安装进度插件"), "无时间线的网易云自动弹出一次插件提示");
  check(document.querySelector<HTMLAnchorElement>(".media-notice__link")?.href === "https://github.com/apoint123/inflink-rs", "插件提示链接到 InfLink-rs");
  check(getComputedStyle(notice()!).position === "absolute" && box(".music-player__artwork").width === artworkWidth,
    "提示卡浮在播放器上，封面保持原来的大小");
  const installButton = () => document.querySelector<HTMLButtonElement>(".media-notice__primary")!;
  check(installButton().textContent === "一键启用", "plugin install is an explicit action");
  const primary = box(".media-notice__primary");
  const link = box(".media-notice__link");
  check(Math.abs((primary.top + primary.bottom) / 2 - (link.top + link.bottom) / 2) <= 2, "一键启用和了解详情在同一条线上居中对齐");
  await act(async () => installButton().click());
  // Plugin binaries are not bundled: clicking install starts on the on-demand "downloading" phase.
  check(installButton().disabled && installButton().textContent?.includes("下载"), "pending installation disables action and shows the downloading phase");
  await act(async () => failInstall!({ kind: "NeedsClose", detail: "cloudmusic.exe is running" }));
  const alert = () => document.querySelector(".media-notice [role=alert]")?.textContent ?? "";
  check(alert().includes("需要先关闭网易云音乐") && !alert().includes("cloudmusic.exe") && alert().includes("关闭网易云并继续"),
    "需要关闭网易云时不显示英文原文，直接给出“关闭网易云并继续”");
  await act(async () => document.querySelector<HTMLButtonElement>(".media-notice__inline-action")!.click());
  check(closes.join() === "false", "关闭网易云并继续先关网易云（不重开）再安装");
  await act(async () => finishInstall!({ keptForeignLoader: false, preservedFiles: [] }));
  check(document.querySelector(".media-notice [role=status]")?.textContent?.includes("重启") && !document.querySelector(".media-notice__primary"),
    "装好后提示重启，不再显示一键启用");
  await act(async () => document.querySelector<HTMLButtonElement>(".media-notice__inline-action")!.click());
  check(closes.join() === "false,true" && document.querySelector(".media-notice [role=status]")?.textContent?.includes("已重启"), "立即重启网易云：结束后重新打开");
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("button.lyrics-view__line--clickable:not([inert])")];
  check(buttons.length === 3 && buttons.every((button) => button.getAttribute("aria-label")?.startsWith("校准进度到")), "估算歌词每行可用键盘操作且有校准标签");
  await act(async () => buttons[0].click());
  check(calibrations[calibrations.length - 1] === 1000, "点击歌词按行时间校准本地秒表");
  fixture.style.width = "300px";
  check(fixture.scrollWidth <= fixture.clientWidth && box(".media-notice").right <= box(".music-player").right + 1, "300px 窄面板中提示卡不撑宽");
  fixture.style.width = "520px";
  await act(async () => document.querySelector<HTMLButtonElement>(".media-notice__close")!.click());
  check(!notice() && document.querySelector(".media-notice-button"), "收起提示卡后头部保留提示图标");
  check(JSON.parse(localStorage.getItem("fly-island-media-diagnostics-dismissed") ?? "[]").includes("cloudmusic.exeneteaseNeedsPlugin"), "按播放器和状态记住已收起，不再自动弹出");
  await act(async () => document.querySelector<HTMLButtonElement>(".media-notice-button")!.click());
  check(notice()?.textContent?.includes("网易云需要安装进度插件"), "点提示图标可以再次打开");
  await act(async () => document.querySelector<HTMLButtonElement>(".media-notice__close")!.click());
  await render({ ...untimed, sourceApp: "QQMusic.exe" });
  check(notice()?.textContent?.includes("21.10.2962") && document.querySelector<HTMLAnchorElement>(".media-notice__link")?.href === "https://y.qq.com/download/", "旧 QQ 显示最低版本和官网链接，网易云收起记录不影响它");
  await render({ ...untimed, sourceApp: "KuGou.exe" });
  check(notice()?.textContent?.includes("设置 → 常规设置 → 播放 → 支持系统播放控制"), "酷狗提示具体设置路径");
  await render({ ...untimed, sourceApp: "other.exe" });
  check(notice()?.textContent?.includes("可点歌词校准"), "其他无时间线播放器提示校准");
  await render({ ...untimed, sourceApp: "healthy.exe", hasTimeline: true });
  check(!notice() && !document.querySelector(".media-notice-button"), "兼容状态正常时没有提示卡也没有提示图标");
  await render({ ...untimed, title: "玻璃", sourceApp: "other.exe", positionMs: 1000 }, { ...ONLINE, lyricsChinese: true } as typeof ONLINE);
  check(document.querySelector(".music-progress--estimated") && document.querySelector<HTMLElement>(".music-progress")!.title.includes("进度为估算") && hit().getAttribute("role") === "progressbar", "估算进度降低透明度、说明校准方式且始终不可拖动");

  // A title too long for the page: two lines at most next to the large cover, one with lyrics.
  const longTitle = "This Is a Very Long Song Title That Keeps Going (Live at the Royal Albert Hall, 2019 Remaster)";
  await render({ ...track(longTitle, 6000), artist: "The Extraordinarily Long-Named Orchestra and Friends" }, { ...ONLINE, lyricsOnline: false });
  const title = document.querySelector<HTMLElement>(".music-player__track")!;
  check(title.getBoundingClientRect().height <= parseFloat(getComputedStyle(title).lineHeight) * 2 + 1 && title.scrollHeight > title.clientHeight &&
    fixture.scrollWidth <= fixture.clientWidth, "很长的歌名最多两行，不撑宽页面");

  // Nothing playing: a page of its own, not an empty player.
  await render({ ...DEFAULT_MEDIA_STATE, updatedAt: Date.now() });
  check(document.querySelector(".music-idle__title")?.textContent === "没有在播放" && document.querySelector(".music-idle__record")
    && !document.querySelector(".music-progress, .music-player__head, .music-player__controls, .music-player__artwork"),
    "没有在播放时是一张静止的唱片和一句说明，没有空的封面、进度条和播放键");
  check(document.querySelector<HTMLButtonElement>(".music-idle__resume")?.textContent === "继续播放" && fixture.scrollWidth <= fixture.clientWidth,
    "空状态只留一个“继续播放”，不撑宽页面");
  const netease = { ...diagnosticPlayers[0], label: "NetEase Music" };
  const lx = (sourceAppId: string) => ({ ...netease, sourceAppId, label: "LX Music", status: "noTimeline" });
  const originalLx = lx("cn.toside.music.desktop");
  const lxN = lx("cn.toside.music.desktop.netease");
  for (const [index, players] of [[originalLx], [lxN], [originalLx, lxN], [lxN, netease]].entries()) {
    diagnosticPlayers.splice(0, diagnosticPlayers.length, ...players);
    await act(async () => { root.render(<I18nProvider><MediaCompatibilitySection key={index} /></I18nProvider>); });
    // Diagnostics are shared across panels and refreshed at most once every five seconds.
    await settle(5200);
    const rows = [...fixture.querySelectorAll<HTMLElement>(".settings-row")];
    const lxRows = rows.filter((row) => row.querySelector(".settings-row__title")?.textContent === "LX Music");
    check(lxRows.length === players.filter((player) => player.label === "LX Music").length &&
      lxRows.every((row) => !row.querySelector(".settings-row__control")),
      `兼容性组合 ${index + 1}：LX 与 LX-N 独立显示且不提供网易云插件操作`);
    check(rows.length === lxRows.length + 1 && rows.filter((row) => row.querySelector(".settings-row__control button")).length === 1,
      `兼容性组合 ${index + 1}：保留且只保留一个网易云插件入口`);
  }
  // Leave the page on a playing song with lyrics, for a look by eye.
  await render(track("晴天", 6000, true));

  results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`;
  results.dataset.result = "passed";
} catch (error) {
  results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  results.dataset.result = "failed";
}
