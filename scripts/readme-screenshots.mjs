// node scripts/readme-screenshots.mjs [name filter]  rewrites the README screenshots in
// docs/assets/screenshots/ (Chinese and English) from the real island: it starts the web-demo Vite,
// opens web-demo/shots.html in headless Chrome / Edge at 2x and captures each view as WebP.
// memory.webp is a real Task Manager capture and is left alone.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, freePort } from "./run-regression.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs/assets/screenshots");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PAGE_BUTTONS = {
  todo: ".dot-button--todo", music: ".dot-button--music", clipboard: ".dot-button--clipboard", shelf: ".dot-button--shelf",
  qq: ".dot-button--messages, .island-message-button", translation: ".dot-button--translation, .island-translate-button",
  agents: ".island__agent-button",
};

const HELPERS = `
window.__wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
window.__click = async (selector) => {
  for (let i = 0; i < 40; i++) { const element = document.querySelector(selector); if (element) { element.click(); return; } await __wait(100); }
  throw new Error("missing " + selector);
};
window.__expand = async (page, selector) => {
  for (let i = 0; i < 50 && !document.querySelector(".island"); i++) await __wait(100);
  const island = () => document.querySelector(".island");
  if (!island().classList.contains("island--expanded")) { await __click(".island__open-button"); await __wait(700); }
  if (!island().classList.contains("island--" + page)) { await __click(selector); await __wait(700); }
};
window.__bottom = () => document.querySelector(".island").getBoundingClientRect().bottom;
`;

const TRANSLATE = `document.querySelector(".island__content textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`;
const OPEN_PLUGINS = `(async () => {
  for (let i = 0; i < 50 && !document.querySelector(".settings-sidebar__item"); i++) await __wait(100);
  [...document.querySelectorAll(".settings-sidebar__item")].find((item) => /^(插件|Plugins)$/.test(item.textContent.trim())).click();
  await __wait(2500);
})()`;
const AUTO_WIDTH = { collapsedAutoWidth: true, collapsedAutoWidthMin: 160, collapsedAutoWidthMax: 720 };

// file: output name without the language suffix. A waiting Agent pops the island open after about
// three seconds, so the collapsed shot uses &calm and is taken before that anyway.
const PANELS = [["agents", "agents"], ["messages", "qq"], ["music", "music"], ["todo", "todo"], ["clipboard", "clipboard"], ["shelf", "shelf"]];
const SHOTS = [
  { file: "collapsed", width: 860, height: 108, query: { calm: "1", settings: JSON.stringify(AUTO_WIDTH) }, wait: 2500, after: 1500 },
  ...PANELS.map(([file, page]) => ({ file, page, width: 780, height: 700, fit: true })),
  { file: "translation", page: "translation", width: 780, height: 700, fit: true, run: TRANSLATE, after: 1500 },
  { file: "approval", page: "agents", width: 780, height: 700, fit: true, query: { approval: "1" }, after: 1500 },
  { file: "plugins", width: 800, height: 600, query: { window: "settings" }, wait: 2000, run: OPEN_PLUGINS },
];
// The six looks in one picture, each on a different page.
const STYLES = [
  ["classic", "dark", "shelf", {}, "dusk"],
  ["liquid", "dark", "qq", { material: "liquidGlass" }, "dusk"],
  ["frosted", "dark", "music", { material: "frostedGlass" }, "ocean"],
  ["classic", "light", "clipboard", { theme: "light" }, "ocean"],
  ["liquid", "light", "todo", { material: "liquidGlass", theme: "light" }, "ocean"],
  ["frosted", "light", "agents", { material: "frostedGlass", theme: "light" }, "dusk"],
];
const STYLE_LABELS = {
  zh: { classic: "经典", liquid: "液态玻璃", frosted: "磨砂玻璃", dark: "深色", light: "浅色" },
  en: { classic: "Classic", liquid: "Liquid Glass", frosted: "Frosted Glass", dark: "Dark", light: "Light" },
};

async function waitForHttp(url) {
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`${url} did not answer.`);
}

async function launchBrowser() {
  const port = await freePort();
  const profile = mkdtempSync(path.join(tmpdir(), "fly-shots-"));
  const browser = spawn(findBrowser(), ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--lang=zh-CN", "--window-size=1400,1000", "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === "page"); } catch { await sleep(150); }
  }
  if (!target) throw new Error("The browser's DevTools endpoint did not come up.");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    if (message.method === "Runtime.exceptionThrown") console.warn("page error:", message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    pending.set(next, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  // The same clock wherever it runs, so the demo's message times look like a working afternoon.
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Shanghai" });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const stop = async () => {
    socket.close();
    browser.kill();
    await sleep(300);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the browser still holds it */ }
  };
  return { send, evaluate, stop };
}

async function open(browser, url, width, height) {
  await browser.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  await browser.send("Page.navigate", { url });
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (await browser.evaluate("document.readyState") === "complete") break;
  }
  await browser.evaluate(HELPERS);
}

async function capture(browser, clip, format = "webp") {
  const { data } = await browser.send("Page.captureScreenshot", { format, quality: format === "webp" ? 88 : undefined, clip: { ...clip, scale: 1 } });
  return data;
}

async function shoot(browser, base, shot, language) {
  const query = new URLSearchParams({ ...(shot.query ?? {}), ...(language === "en" ? { lang: "en" } : {}) });
  await open(browser, `${base}?${query}`, shot.width, shot.height);
  await sleep(shot.wait ?? 1500);
  if (shot.page) await browser.evaluate(`__expand(${JSON.stringify(shot.page)}, ${JSON.stringify(PAGE_BUTTONS[shot.page])})`);
  if (shot.run) await browser.evaluate(shot.run);
  await sleep(shot.after ?? 900);
  const height = shot.fit ? Math.min(shot.height, Math.ceil(await browser.evaluate("__bottom()") + 40)) : shot.height;
  return capture(browser, { x: 0, y: 0, width: shot.width, height }, shot.format);
}

/** The six looks side by side with their names underneath, drawn as a page and captured. */
async function shootStyles(browser, base, language) {
  const tiles = [];
  for (const [material, tone, page, query, wallpaper] of STYLES) {
    const image = await shoot(browser, base, { page, width: 700, height: 500, query: { ...query, wallpaper }, format: "png" }, language);
    const labels = STYLE_LABELS[language];
    tiles.push(`<figure><img src="data:image/png;base64,${image}"><figcaption>${labels[material]} · ${labels[tone]}</figcaption></figure>`);
  }
  const html = `<!doctype html><style>
    body { margin: 0; background: #fff; font: 600 17px "Microsoft YaHei UI", "Segoe UI", sans-serif; color: #282830; }
    main { display: grid; grid-template-columns: repeat(3, 525px); gap: 8px; }
    figure { margin: 0; } img { display: block; width: 525px; height: 375px; }
    figcaption { height: 38px; line-height: 38px; text-align: center; }
  </style><main>${tiles.join("")}</main>`;
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1591, height: 842, deviceScaleFactor: 2, mobile: false });
  await browser.send("Page.navigate", { url: "about:blank" });
  await sleep(300);
  await browser.evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close(); Promise.all([...document.images].map((image) => image.decode()))`);
  return capture(browser, { x: 0, y: 0, width: 1591, height: 842 });
}

async function main() {
  const filter = process.argv[2];
  const port = await freePort();
  const vite = spawn(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "--config", "vite.web-demo.config.ts", "--port", String(port), "--strictPort"],
    { cwd: root, stdio: "ignore" });
  const base = `http://localhost:${port}/shots.html`;
  let browser;
  try {
    await waitForHttp(base);
    browser = await launchBrowser();
    for (const language of ["zh", "en"]) {
      const suffix = language === "en" ? "-en" : "";
      for (const shot of SHOTS) {
        if (filter && !shot.file.includes(filter)) continue;
        writeFileSync(path.join(outDir, `${shot.file}${suffix}.webp`), Buffer.from(await shoot(browser, base, shot, language), "base64"));
        console.log(`✓ ${shot.file}${suffix}.webp`);
      }
      if (filter && !"styles".includes(filter)) continue;
      const name = `styles-${language}.webp`;
      writeFileSync(path.join(outDir, name), Buffer.from(await shootStyles(browser, base, language), "base64"));
      console.log(`✓ ${name}`);
    }
  } finally {
    await browser?.stop();
    vite.kill();
  }
}

await main();
