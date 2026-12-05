// README screenshots: the real island on the website demo's content (demoData.ts, mocks.ts), with no
// pretend mouse and a few plugins installed. scripts/readme-screenshots.mjs opens it in headless
// Chrome and captures each view. Served by the web-demo Vite config, never built for the website.
// ?lang=en, &theme=light, &material=liquidGlass|frostedGlass, &wallpaper=<name>, &approval (a waiting
// permission request), &plugins=<ids>, &settings=<JSON merged into the island settings>,
// &window=settings (the settings window instead of the island), &calm (no Agent waiting for you).
import React from "react";
import ReactDOM from "react-dom/client";
import "../src/styles/tokens.css";
import "../src/styles/fonts.css";
import "../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../src/i18n";
import { IslandApp } from "../src/windows/island/IslandApp";
import { SettingsWindow } from "../src/windows/settings/SettingsWindow";
import { trackIslandTopEdge } from "../src/windows/island/topEdge";
import { installSameWindowStorageEvents } from "../src/lib/sameWindowStorageEvents";
import { NATIVE_PLUGINS_KEY } from "../src/features/plugins/native/storage";
import { demoData } from "./demoData";
import { installDemoMocks } from "./mocks";
import { installShotMocks } from "./shotsMocks";

const query = new URLSearchParams(location.search);
const language = query.get("lang") === "en" ? "en" : "zh";
const data = demoData[language];
Object.assign(globalThis, { isTauri: true });

for (const key of Object.keys(localStorage)) if (key.startsWith("fly-island-")) localStorage.removeItem(key);
const now = Date.now();
const today = new Date();
localStorage.setItem(LOCALE_STORAGE_KEY, language === "en" ? "en" : "zh-CN");
localStorage.setItem("fly-island-current-date", `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
localStorage.setItem("fly-island-detached-settings", "false");
localStorage.setItem("fly-island-qq-notification-access-requested", "true");
localStorage.setItem("fly-island-community-invite-seen", "true");
localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify((query.get("plugins") ?? "battery,antigravity,kimiCode,zcode,relay,dingtalk,feishu,wecom").split(",").filter(Boolean)));
localStorage.setItem("fly-island-message-source-order", JSON.stringify(["wechat", "dingtalk", "feishu", "wecom", "qq", "qqMail"]));
localStorage.setItem("fly-island-settings", JSON.stringify({
  lyricsOnline: true,
  musicPageStyle: "vinyl",
  // Smaller corners than the default, as most people set them.
  islandCornerRadius: 20,
  collapsedCornerRadius: 12,
  collapsedPriority: ["agent", "lyrics", "todo"],
  agentShowModel: false,
  agentShowActivity: false,
  agentShowElapsed: false,
  ...(query.get("theme") ? { colorScheme: query.get("theme") } : {}),
  ...(query.get("material") ? { material: query.get("material") } : {}),
  ...(query.get("settings") ? JSON.parse(query.get("settings")!) : {}),
}));
if (query.has("approval")) localStorage.setItem("fly-island-agent-approval", JSON.stringify({ onIsland: true }));
localStorage.setItem("fly-island-todos", JSON.stringify(data.todos.map((title, index) => ({
  id: `t${index}`, title, completed: index === 2, createdAt: now - (3 - index) * 3_600_000,
}))));

installDemoMocks(data, language);
installShotMocks(language, query.has("approval"), query.has("calm"));
trackIslandTopEdge();
installSameWindowStorageEvents();

const WALLPAPERS: Record<string, string> = {
  dusk: "radial-gradient(120% 140% at 0% 100%, #6a3fa0 0%, transparent 60%), radial-gradient(120% 140% at 100% 0%, #c0587e 0%, transparent 55%), linear-gradient(135deg, #3b2a6b, #a24f86)",
  ocean: "radial-gradient(120% 140% at 0% 0%, #1f6fa3 0%, transparent 60%), radial-gradient(120% 140% at 100% 100%, #5b4fc4 0%, transparent 55%), linear-gradient(135deg, #1d4f8a, #4a46b0)",
  dawn: "radial-gradient(120% 140% at 0% 100%, #f2b38a 0%, transparent 60%), radial-gradient(120% 140% at 100% 0%, #9fb7f0 0%, transparent 55%), linear-gradient(135deg, #e8a7a0, #a6b9ee)",
  forest: "radial-gradient(120% 140% at 0% 0%, #2f8a7a 0%, transparent 60%), radial-gradient(120% 140% at 100% 100%, #2d5d9a 0%, transparent 55%), linear-gradient(135deg, #1f5f5a, #2c4f86)",
};
const WALLPAPER_LUMA: Record<string, number> = { dusk: 0.35, ocean: 0.35, dawn: 0.72, forest: 0.35 };
const wallpaperName = query.get("wallpaper") ?? "dusk";
const wallpaper = WALLPAPERS[wallpaperName] ?? WALLPAPERS.dusk;
document.documentElement.style.background = wallpaper;
document.documentElement.style.minHeight = "100%";
document.body.style.background = "transparent";
const material = query.get("material");
if (material === "liquidGlass" || material === "frostedGlass") {
  const glassStyle = document.createElement("style");
  const luma = WALLPAPER_LUMA[wallpaperName] ?? 0.35;
  glassStyle.textContent = `.island__glass-backdrop { background: ${wallpaper}; --glass-backdrop-luma: ${luma}; }`;
  document.head.appendChild(glassStyle);
}
if (!query.has("approval")) {
  const style = document.createElement("style");
  style.textContent = ".island--agents.island--expanded, .island--agents .island__expanded { --expanded-island-height: 332px !important; height: 332px !important; }"
    + ".agent-session__host-icon { width: 14px; height: 14px; border-radius: 3px; object-fit: contain; }";
  document.head.appendChild(style);
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      {query.get("window") === "settings" ? <SettingsWindow /> : <IslandApp />}
    </I18nProvider>
  </React.StrictMode>,
);
