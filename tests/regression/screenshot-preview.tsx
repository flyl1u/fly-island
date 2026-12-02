import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/windows/screenshot/ScreenshotSaveDialog.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotResizePreview } from "../../src/windows/screenshot/ScreenshotResizePreview";
import { DocumentSavePreview } from "../../src/windows/screenshot-document/DocumentSavePreview";
import { clearDocumentImages, type Region } from "../../src/features/screenshot/scroll/renderDocument";
import type { DocumentInfo } from "../../src/features/screenshot/scroll/api";
import type { Annotation } from "../../src/features/screenshot/annotations";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem("fly-island-locale", lang);
const t = TRANSLATIONS[lang].screenshot;
const checks: string[] = [];
const check = (ok: unknown, label: string) => checks.push(`${ok ? "PASS" : "FAIL"} ${label}`);
const finish = () => {
  document.getElementById("results")!.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some(v => v.startsWith("FAIL")) ? "failed" : "passed";
};
window.addEventListener("error", event => { check(false, event.error?.stack ?? event.message); finish(); });
window.addEventListener("unhandledrejection", event => { check(false, event.reason?.stack ?? event.reason); finish(); });
const pause = () => new Promise(resolve => setTimeout(resolve, 30));
const until = async (ready: () => boolean) => {
  for (let step = 0; step < 150; step++) { if (ready()) return; await act(pause); }
  throw new Error("Preview did not finish rendering the visible original pixels");
};
const style = document.createElement("style");
style.textContent = ".screenshot-save-preview{box-sizing:border-box;width:760px;height:480px;flex:none}#results{white-space:pre-wrap}";
document.head.append(style);
const root = createRoot(document.getElementById("root")!);
const requests: string[] = [];
const sourceWidth = 926, tileHeight = 1024;

// Two-pixel stripes disappear when the old 128 px thumbnail is stretched to 236%.
const tileBytes = (id: number) => {
  const source = document.createElement("canvas"); source.width = sourceWidth; source.height = tileHeight + 2;
  const context = source.getContext("2d")!, pixels = context.createImageData(source.width, source.height);
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
    const at = (y * source.width + x) * 4, originalY = id * tileHeight + y - 1;
    pixels.data.set([30 + id * 3, Math.floor(x / 2) % 2 ? 255 : 0, Math.floor(originalY / 3) % 2 ? 240 : 10, 255], at);
  }
  context.putImageData(pixels, 0, 0);
  const encoded = source.toDataURL("image/png").split(",")[1];
  return Uint8Array.from(atob(encoded), value => value.charCodeAt(0)).buffer;
};
mockIPC((command, payload) => {
  if (command !== "screenshot_document_image") throw new Error(`Preview invoked unrelated command ${command}`);
  const path = String((payload as { path: string }).path); requests.push(path);
  const match = /\/capture-(\d+)\.png$/.exec(path);
  if (!match) throw new Error(`Preview requested a thumbnail instead of the original tile: ${path}`);
  return tileBytes(Number(match[1]));
});
const infoFor = (height: number): DocumentInfo => ({ width: sourceWidth, height,
  tiles: Array.from({ length: Math.ceil(height / tileHeight) }, (_, id) => ({ id, path: `C:/owned/capture-${id}.png`,
    y: id * tileHeight, sourceY: 1, height: Math.min(tileHeight, height - id * tileHeight), sourceHeight: tileHeight + 2 })) });
const host = () => document.querySelector<HTMLDivElement>(".screenshot-save-preview")!;
const content = () => document.querySelector<HTMLDivElement>(".screenshot-save-preview-content")!;
const canvas = () => content().querySelector("canvas")!;
let sequence = 0;
const render = async (info: DocumentInfo, region: Region, width: number, height: number, items: Annotation[] = []) => {
  clearDocumentImages(); requests.length = 0;
  await act(async () => { root.render(<I18nProvider><ScreenshotResizePreview key={++sequence} original={region}
    width={width} height={height} label={t.saveTitle} onWheel={() => {}}>
    <DocumentSavePreview info={info} region={region} items={items}/>
  </ScreenshotResizePreview></I18nProvider>); });
  await until(() => !!canvas().style.width && canvas().width === Math.ceil(parseFloat(canvas().style.width) * devicePixelRatio));
};
const pixelAt = (region: Region, x: number, y: number) => {
  const box = content().getBoundingClientRect(), target = canvas();
  const px = Math.floor(((x - region.x) * box.width / region.width - parseFloat(target.style.left)) * devicePixelRatio);
  const py = Math.floor(((y - region.y) * box.height / region.height - parseFloat(target.style.top)) * devicePixelRatio);
  return target.getContext("2d")!.getImageData(px, py, 1, 1).data;
};
const full: Region = { x: 0, y: 0, width: sourceWidth, height: 3872 };
await render(infoFor(full.height), full, Math.round(full.width * 2.36), Math.round(full.height * 2.36));
check(requests.length > 0 && requests.length <= 2 && requests.every(path => path.includes("/capture-")),
  "236% preview reads only visible original tiles, never 128 px thumbnail tiles");
const initialHeight = canvas().height;
check(Math.abs(canvas().width - parseFloat(canvas().style.width) * devicePixelRatio) < 1 &&
  Math.abs(canvas().height - parseFloat(canvas().style.height) * devicePixelRatio) < 1 &&
  canvas().width <= host().clientWidth * devicePixelRatio + 1 && canvas().height <= host().clientHeight * devicePixelRatio + 1,
  "preview backing pixels match device scale and remain limited to the viewport");
const dark = pixelAt(full, 20.5, 20.5), light = pixelAt(full, 22.5, 20.5);
check(dark[1] < 80 && light[1] > 175 && light[1] - dark[1] > 120,
  "236% preview preserves two-pixel original detail rather than enlarging a blurred thumbnail");

const long: Region = { ...full, height: 60000 };
await render(infoFor(long.height), long, long.width, long.height);
check(content().getBoundingClientRect().height > 40000 && canvas().height <= host().clientHeight * devicePixelRatio + 1 &&
  Math.abs(canvas().height - initialHeight) <= 32 * devicePixelRatio && requests.length <= 2,
  "60000 px document retains width-fit scrolling while canvas allocation and tile reads stay bounded");
const before = canvas().getContext("2d")!.getImageData(20, 20, 1, 1).data[0]; requests.length = 0;
await act(async () => { host().scrollTop = 6000; host().dispatchEvent(new Event("scroll")); });
await until(() => parseFloat(canvas().style.top) > 5000 && requests.length > 0);
const target = canvas(), sy = content().getBoundingClientRect().height / long.height;
const visibleY = (parseFloat(target.style.top) + 20 / devicePixelRatio) / sy;
const expectedId = Math.floor(visibleY / tileHeight);
const after = target.getContext("2d")!.getImageData(20, 20, 1, 1).data[0];
check(requests.length <= 2 && requests.some(path => path.endsWith(`/capture-${expectedId}.png`)) &&
  after === 30 + expectedId * 3 && after !== before,
  "scrolling requests the newly visible original tiles and updates their actual pixels");

const crop: Region = { x: 148, y: 2057, width: 500, height: 1600 };
const mark: Annotation = { kind: "rect", color: "#ff0000", width: 1, filled: true,
  from: { x: crop.x + 40, y: crop.y + 60 }, to: { x: crop.x + 100, y: crop.y + 120 } };
await render(infoFor(60000), crop, 1000, 800, [mark]);
const inside = pixelAt(crop, crop.x + 70, crop.y + 90), outside = pixelAt(crop, crop.x + 70, crop.y + 170);
const background = pixelAt(crop, crop.x + 10.5, crop.y + 10.5);
check(inside[0] === 255 && inside[1] === 0 && outside[0] !== 255 && background[0] === 36 &&
  requests.every(path => /capture-[23]\.png$/.test(path)),
  "cropped source offsets and annotations stay aligned when width doubles and height halves");
await act(async () => root.unmount()); clearDocumentImages(); finish();
