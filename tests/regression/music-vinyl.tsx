// pnpm dev, then open /tests/regression/music-vinyl.html. Renders the real music page in its vinyl
// style at the page's size (520 x 274 on the island's black), with get_lyrics mocked: the record
// spins while playing and stops where it is when paused, the plain white arm rests on it and swings
// 35° off; the song and centred lyrics sit on the right, and the progress bar and a symmetric
// transport run across the bottom.
// ?view=playing|paused|nolyrics|nocover|narrow|light|classic shows one state.
import "../../src/styles/tokens.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import type { MediaState } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { MusicPlayerPanel } from "../../src/features/media/MusicPlayerPanel";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem("fly-island-locale", "zh-CN");
localStorage.removeItem("fly-island-media-diagnostics-dismissed");

const COVER = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e89a5c"/><stop offset="52%" stop-color="#8b5a8e"/><stop offset="100%" stop-color="#2c3e6b"/>
    </linearGradient></defs>
    <rect width="120" height="120" fill="url(#bg)"/>
    <path d="M0 84 Q34 62 66 78 T120 72 L120 120 L0 120 Z" fill="#1d2238" fill-opacity="0.55"/>
  </svg>`,
)}`;
const LRC = [
  "[00:01.00]故事的小黄花",
  "[00:05.00]从出生那年就飘着",
  "[00:09.00]童年的荡秋千",
  "[00:13.00]随记忆一直晃到现在",
  "[00:17.00]吹着前奏望着天空",
  "[00:21.00]我想起花瓣试着掉落",
  "[00:25.00]为你翘课的那一天",
  "[00:29.00]花落的那一天",
].join("\n");

mockIPC((command, payload) => {
  if (command === "plugin:event|listen") return 1;
  if (command === "plugin:event|unlisten") return null;
  if (command === "get_media_diagnostics") return { players: [] };
  if (command !== "get_lyrics") return null;
  const query = (payload as { query: Record<string, unknown> }).query;
  return query.title === "晴天" ? { source: "lrclib", lrc: LRC, durationMs: 269_000 } : null;
});

const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
const root = createRoot(fixture);
const messages: string[] = [];
const LYRICS = { lyricsFolder: "", lyricsOnline: true, lyricsOffsetMs: 0, lyricWordFill: false };

function makeTrack(overrides: Partial<MediaState> = {}): MediaState {
  return {
    ...DEFAULT_MEDIA_STATE, available: true, title: "晴天", artist: "周杰伦", album: "叶惠美", thumbnail: COVER,
    durationMs: 269_000, positionMs: 14_000, hasTimeline: true, canSeek: true, canNext: true, canPrevious: true,
    activeSessionId: "test-player", canShuffle: true, canRepeat: true, repeatMode: "none",
    volume: 0.6, updatedAt: Date.now(), playbackStatus: "playing",
    ...overrides,
  };
}

async function render(mediaState: MediaState, { width = 520, light = false, style = "vinyl" as "vinyl" | "classic" } = {}) {
  fixture.style.width = `${width}px`;
  // The vinyl page is 80px taller (MUSIC_VINYL_EXPANDED_ISLAND_HEIGHT 400 against 320).
  fixture.style.height = style === "vinyl" ? "314px" : "234px";
  fixture.dataset.tone = light ? "light" : "dark";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  await act(async () => {
    root.render(
      <StrictMode><I18nProvider>
        <MusicPlayerPanel mediaState={mediaState} isTrackChanging={false} commandError={null} onOpenSettings={() => {}}
          onPlayPause={() => {}} onNext={() => {}} onPrevious={() => {}} onSeek={() => {}} onSetVolume={() => {}}
          onSetPlayMode={() => {}} lyricsSettings={LYRICS} pageStyle={style} />
      </I18nProvider></StrictMode>,
    );
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

const settle = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

function check(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
}

function rotationDeg(transform: string): number {
  if (!transform || transform === "none") return 0;
  const matrix = new DOMMatrixReadOnly(transform);
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
}

const centerOf = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const isInside = (inner: DOMRect, outer: DOMRect, tolerance = 1.5) =>
  inner.left >= outer.left - tolerance && inner.top >= outer.top - tolerance
  && inner.right <= outer.right + tolerance && inner.bottom <= outer.bottom + tolerance;
// color-mix() resolves to color(srgb …) rather than rgb(…).
const isWhite = (color: string) => color === "rgb(255, 255, 255)" || color === "color(srgb 1 1 1)";
const el = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const box = (selector: string) => el(selector).getBoundingClientRect();

/** The arm's true screen box: sampled points along the rod plus the cartridge and pivot. */
function armRect(): DOMRect {
  const rod = el<SVGPathElement>(".music-vinyl__tonearm-rod");
  const rects = [box(".music-vinyl__tonearm-head"), box(".music-vinyl__pivot-halo")];
  let left = Math.min(...rects.map((r) => r.left));
  let top = Math.min(...rects.map((r) => r.top));
  let right = Math.max(...rects.map((r) => r.right));
  let bottom = Math.max(...rects.map((r) => r.bottom));
  const ctm = rod.getScreenCTM();
  if (ctm) {
    const total = rod.getTotalLength();
    for (let i = 0; i <= 16; i += 1) {
      const p = rod.getPointAtLength((total * i) / 16).matrixTransform(ctm);
      left = Math.min(left, p.x); top = Math.min(top, p.y); right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
    }
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

const view = new URLSearchParams(location.search).get("view");

if (view) {
  results.remove();
  if (view === "paused") {
    await render(makeTrack());
    await settle(650);
    await render(makeTrack({ playbackStatus: "paused" }));
    await settle(540);
  } else if (view === "nolyrics") {
    await render(makeTrack({ title: "没有歌词的歌" }));
  } else if (view === "nocover") {
    await render(makeTrack({ thumbnail: null }));
  } else if (view === "narrow") {
    await render(makeTrack({ title: "This Is a Very Long Song Title For Narrow Expanded Island Testing" }), { width: 360 });
  } else if (view === "light") {
    await render(makeTrack(), { light: true });
  } else if (view === "classic") {
    await render(makeTrack(), { style: "classic" });
  } else {
    await render(makeTrack());
  }
} else {
  try {
    // 1. Playing: a plain record, one white arm resting on it, lyrics as a list.
    await render(makeTrack());
    await settle(540);
    const panel = () => box(".music-vinyl");
    check(document.querySelector(".music-player--vinyl") && !document.querySelector(".music-player__head"),
      "唱片样式替换经典头部，不再渲染经典封面");
    check(!document.querySelector(".music-vinyl__glow, .music-vinyl__sheen, .music-vinyl__groove"),
      "唱片没有额外的底光、反光和纹路层（纹路和反光画在唱片自身的背景上）");
    check(document.querySelectorAll(".music-vinyl__tonearm-rod").length === 1
      && document.querySelectorAll(".music-vinyl__pivot").length === 1,
      "唱臂只有一根杆、一个支点");
    const rod = el<SVGPathElement>(".music-vinyl__tonearm-rod");
    check(isWhite(getComputedStyle(rod).stroke) && getComputedStyle(rod).fill === "none",
      "深色岛上唱臂是纯白细杆，无填充");

    const playAnimation = el(".music-vinyl__rotor").getAnimations()[0];
    check(playAnimation?.playState === "running", "播放时唱片在转");

    const disc = box(".music-vinyl__disc");
    const discCenter = centerOf(disc);
    const radius = disc.width / 2;
    const pivot = centerOf(box(".music-vinyl__pivot"));
    check(pivot.y < disc.top && Math.abs(pivot.x - discCenter.x) < 1.5,
      `支点在唱片正上方 (${pivot.x.toFixed(1)}, ${pivot.y.toFixed(1)})`);
    const rim = (disc.width - el(".music-vinyl__rotor").offsetWidth) / 2 / radius;
    check(rim > 0.06 && rim < 0.1, `外圈半透明边约占半径 8% (${(rim * 100).toFixed(1)}%)`);
    const labelRatio = el(".music-vinyl__label").offsetWidth / el(".music-vinyl__rotor").offsetWidth;
    check(labelRatio > 0.71 && labelRatio < 0.76, `封面约占黑胶 74% (${(labelRatio * 100).toFixed(1)}%)`);

    const playingHead = distance(centerOf(box(".music-vinyl__tonearm-head")), discCenter);
    check(playingHead > radius * 0.65 && playingHead < radius * 0.9,
      `播放时唱头落在唱片外圈 (${(playingHead / radius).toFixed(2)}R)`);
    const playingAngle = rotationDeg(getComputedStyle(el(".music-vinyl__tonearm-arm")).transform);
    check(isInside(disc, panel()) && isInside(armRect(), panel()), "唱片与唱臂都在页面内");
    const turntable = box(".music-vinyl__turntable");
    check(Math.abs(turntable.height - panel().height) < 1, `转盘占满唱片区高度，唱片直径 ${disc.width.toFixed(1)}px`);

    // 2. The right column: the song and centred lyrics.
    // The column's content box: its right padding moves the lyrics towards the record.
    const info = box(".lyrics-view");
    const infoCenter = info.left + info.width / 2;
    const list = el(".lyrics-view");
    const rows = [...document.querySelectorAll<HTMLElement>(".lyrics-view__line:not([data-lyric-offscreen])")]
      .filter((row) => getComputedStyle(row).opacity !== "0");
    check(list.classList.contains("lyrics-view--list") && getComputedStyle(list).textAlign === "center",
      "唱片样式的歌词是居中的多行列表");
    check(rows.length === 5, `歌词列表显示五行，不再挤满七行 (${rows.length} 行)`);
    const centres = rows.map((row) => centerOf(row.getBoundingClientRect()).y).sort((a, b) => a - b);
    const steps = centres.slice(1).map((y, i) => y - centres[i]);
    check(steps.every((step) => step >= 20), `歌词行距留出半行空气 (${steps.map((step) => step.toFixed(1)).join(" / ")}px)`);
    check(Number.parseInt(getComputedStyle(el(".lyrics-view__line--current")).fontWeight, 10) >= 600
      && Number.parseFloat(getComputedStyle(el(".lyrics-view__line--current")).fontSize) >= 16,
      "当前句加粗、字号不小于 16px（歌词原来偏细）");
    const current = el(".lyrics-view__line--current");
    const centerX = (selector: string) => { const r = box(selector); return r.left + r.width / 2; };
    const textCenter = (element: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const r = range.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    check(Math.abs(textCenter(current) - infoCenter) < 2 && Math.abs(textCenter(el(".music-vinyl__track")) - infoCenter) < 2,
      "歌名和当前句都在右栏中线上");
    const title = el(".music-vinyl__track");
    const sub = el(".music-vinyl__sub");
    check(getComputedStyle(sub).color !== getComputedStyle(title).color
      && Number.parseFloat(getComputedStyle(sub).fontSize) <= Number.parseFloat(getComputedStyle(title).fontSize) - 4,
      "歌手一行是更小的灰字，和歌名拉开层级");
    const sideLine = el(".lyrics-view__line--side:not(.lyrics-view__line--current)");
    const sideScale = new DOMMatrix(getComputedStyle(sideLine).transform).a;
    check(Number.parseFloat(getComputedStyle(sub).fontSize) < 12 && Math.abs(sideScale - 1) < 0.01
      && getComputedStyle(sideLine).fontSize === "13.5px" && getComputedStyle(sideLine).fontWeight === "400"
      && getComputedStyle(current).fontSize === "16px"
      && getComputedStyle(sideLine).color !== getComputedStyle(current).color,
      "歌手和非当前歌词都比当前句小一档、暗一档；旁行按 13.5px 实际字号渲染");
    const textBox = (element: HTMLElement) => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect(); };
    const lineBox = textBox(current);
    const towardsRecord = lineBox.left - disc.right;
    const towardsEdge = panel().right - lineBox.right;
    check(disc.left - panel().left >= 12 && Math.abs(towardsEdge - towardsRecord - 40) < 4,
      `当前句比两边留白相等的位置再往唱片靠 20px (${towardsRecord.toFixed(1)} / ${towardsEdge.toFixed(1)}px)`);
    check(!document.querySelector(".music-equalizer, .music-vinyl__aside button"), "唱片样式右上角没有按钮，设置收进播放模式菜单");

    // 3. The shared bottom: the progress bar across the page, then one symmetric row.
    const section = box(".music-player");
    const progress = box(".music-progress");
    const controls = box(".music-player__controls");
    check(progress.top >= panel().bottom && controls.top >= progress.bottom
      && Math.abs(progress.width - section.width) < 1, "进度条在唱片区下方占满整行");
    check(Math.abs(controls.bottom - (section.bottom + 8)) < 1.5,
      `播放控制下移 8px，占用岛的底部留白 (${(controls.bottom - section.bottom).toFixed(1)}px)`);
    const sides = [...document.querySelectorAll<HTMLElement>(".music-transport .music-mode-menu > .music-control-button--side, .music-transport .music-volume > .music-control-button--side")];
    const play = centerX(".music-control-button--primary");
    const [mode, volume] = sides.map((button) => button.getBoundingClientRect());
    check(sides.length === 2 && document.querySelectorAll(".music-transport button").length === 5
      && Math.abs(mode.width - volume.width) < 0.5
      && Math.abs((play - (mode.left + mode.width / 2)) - ((volume.left + volume.width / 2) - play)) < 1
      && Math.abs(play - (section.left + section.width / 2)) < 1,
      "播放模式和音量一左一右对称，播放键在正中");
    const strokeOf = (button: Element) => Number.parseFloat(getComputedStyle(button.querySelector("svg")!).strokeWidth);
    check(sides.every((button) => button.querySelector("svg")!.getBoundingClientRect().width >= 19 && strokeOf(button) >= 2),
      "两侧按钮的线条图标和上一首 / 下一首一样粗");
    check(fixture.scrollWidth <= fixture.clientWidth, "播放态无横向溢出");

    // 4. Paused: the record stops where it is; the arm swings 35° off the record.
    await render(makeTrack({ playbackStatus: "paused" }));
    await settle(540);
    const pausedAnimation = el(".music-vinyl__rotor").getAnimations()[0];
    check(pausedAnimation?.playState === "paused", "暂停时唱片停转");
    check(getComputedStyle(el(".music-vinyl__rotor")).transform !== "none", "暂停时唱片停在当前角度");
    const delta = Math.abs(playingAngle - rotationDeg(getComputedStyle(el(".music-vinyl__tonearm-arm")).transform));
    check(delta > 34 && delta < 36, `暂停时唱臂抬开 35° (${delta.toFixed(1)}°)`);
    const pausedDisc = box(".music-vinyl__disc");
    check(distance(centerOf(box(".music-vinyl__tonearm-head")), centerOf(pausedDisc)) > pausedDisc.width / 2,
      "暂停时唱头离开唱片");
    check(isInside(armRect(), panel()), "抬起的唱臂不出唱片区");

    // 4. No cover: a dark grey centre with a note.
    await render(makeTrack({ thumbnail: null }));
    check(document.querySelector(".music-vinyl__fallback-icon") && !document.querySelector(".music-vinyl__label img"),
      "无封面时中心是深灰圆加音符");

    // 5. No lyrics: the name grows and sits in the middle of the column.
    await render(makeTrack({ title: "这是一首没有歌词而且标题非常非常长需要最多两行省略展示的测试歌曲名称示例" }));
    await settle(80);
    const bigTitle = el(".music-vinyl__track");
    const meta = box(".music-vinyl__meta");
    const head = box(".music-vinyl__head");
    const column = box(".music-vinyl__info");
    check(document.querySelector(".music-vinyl--no-lyrics") && getComputedStyle(bigTitle).fontSize === "20px"
      && Math.abs(centerOf(meta).y - centerOf(head).y) < 2 && head.height > 80,
      "无歌词时歌名放大到 20px，在歌词让出的空间里垂直居中");
    check(bigTitle.getBoundingClientRect().right <= column.right + 1 && fixture.scrollWidth <= fixture.clientWidth,
      "无歌词长标题不溢出");

    // 6. Narrow island: the turntable is sized by the height until the width runs short.
    const longTitle = makeTrack({ title: "This Is a Very Long Song Title For Narrow Expanded Island Testing" });
    await render(longTitle, { width: 360 });
    const narrowDisc = box(".music-vinyl__disc");
    check(narrowDisc.width <= disc.width + 0.5 && isInside(narrowDisc, panel()) && isInside(armRect(), panel())
      && fixture.scrollWidth <= fixture.clientWidth,
      `窄岛上唱片与长歌名不溢出 (${narrowDisc.width.toFixed(1)}px)`);
    await render(longTitle, { width: 280 });
    const tightDisc = box(".music-vinyl__disc");
    check(tightDisc.width < narrowDisc.width && isInside(armRect(), panel()) && fixture.scrollWidth <= fixture.clientWidth,
      `更窄时唱片同比缩小 (${tightDisc.width.toFixed(1)}px)`);

    // 7. Light island: the arm turns grey.
    await render(makeTrack(), { light: true });
    await settle(60);
    check(!isWhite(getComputedStyle(el(".music-vinyl__tonearm-rod")).stroke)
      && isInside(armRect(), panel()) && fixture.scrollWidth <= fixture.clientWidth,
      "浅色岛上唱臂换成灰色，布局完整");

    // 8. Classic style keeps its own head and centred lyrics.
    await render(makeTrack(), { style: "classic" });
    check(document.querySelector(".music-player__head") && !document.querySelector(".music-vinyl")
      && document.querySelector(".lyrics-view--centered"),
      "经典样式仍是封面头部加居中歌词");

    await render(makeTrack());
    results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`;
    results.dataset.result = "passed";
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
    results.dataset.result = "failed";
    document.documentElement.dataset.testResult = "failed";
  }
}
