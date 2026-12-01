// The website's live demo: the real island, with the native side mocked (mocks.ts) and a pretend
// mouse showing it off (tour.ts). Built on its own with `pnpm build:web-demo` and embedded in the
// website as an iframe; ?lang=en switches the interface and the content.
import React from "react";
import ReactDOM from "react-dom/client";
import "../src/styles/tokens.css";
import "../src/styles/fonts.css";
import "../src/styles/base.css";
import "./demo.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../src/i18n";
import { IslandApp } from "../src/windows/island/IslandApp";
import { trackIslandTopEdge } from "../src/windows/island/topEdge";
import { installSameWindowStorageEvents } from "../src/lib/sameWindowStorageEvents";
import { AGENT_QUOTA_SOURCES } from "../src/features/appearance/settingsLimits";
import { COLOR_REFRESH_KEY } from "../src/features/appearance/storage";
import { MESSAGE_SOURCE_ORDER_KEY } from "../src/features/messages/sourceOrder";
import { NATIVE_PLUGINS_KEY } from "../src/features/plugins/native/storage";
import { demoData } from "./demoData";
import { installDemoMocks } from "./mocks";
import { startTour } from "./tour";

const query = new URLSearchParams(location.search);
const language = query.get("lang") === "en" ? "en" : "zh";
const data = demoData[language];
Object.assign(globalThis, { isTauri: true });

// Reset the demo's settings and tasks while preserving the parent website's language preference.
for (const key of Object.keys(localStorage)) {
  if (key.startsWith("fly-island-") && key !== "fly-island-language") localStorage.removeItem(key);
}
const now = Date.now();
const today = new Date();
localStorage.setItem(LOCALE_STORAGE_KEY, language === "en" ? "en" : "zh-CN");
document.documentElement.lang = language === "en" ? "en" : "zh-CN";
localStorage.setItem("fly-island-current-date", `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
localStorage.setItem("fly-island-detached-settings", "false");
localStorage.setItem("fly-island-qq-notification-access-requested", "true");
// The demo has no About page to open, so the community group's red dots would never go away.
localStorage.setItem("fly-island-community-invite-seen", "true");
localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify(["kimiCode", "zcode", "antigravity", "relay", "dingtalk", "feishu", "wecom"]));
localStorage.setItem(MESSAGE_SOURCE_ORDER_KEY, JSON.stringify(["wechat", "dingtalk", "feishu", "wecom", "qq", "qqMail"]));
localStorage.setItem(COLOR_REFRESH_KEY, "1");
// A started task shows on the collapsed island ahead of the Agent task, so starting one is visible.
localStorage.setItem("fly-island-settings", JSON.stringify({
  islandBackgroundColor: "#18181D",
  islandCornerRadius: 12,
  collapsedCornerRadius: 6,
  lyricsOnline: true,
  collapsedPriority: ["todo", "agent", "lyrics"],
  agentQuotaSources: AGENT_QUOTA_SOURCES,
  expandTrigger: "click",
}));
localStorage.setItem("fly-island-todos", JSON.stringify(data.todos.map((title, index) => ({
  id: `t${index}`, title, completed: index === 2, createdAt: now - (3 - index) * 3_600_000,
}))));

const remindOffice = installDemoMocks(data, language);
trackIslandTopEdge();
installSameWindowStorageEvents();

window.addEventListener("pointerdown", () => { document.documentElement.dataset.inputModality = "pointer"; }, true);
window.addEventListener("keydown", (event) => { if (event.key === "Tab") document.documentElement.dataset.inputModality = "keyboard"; }, true);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      <IslandApp />
    </I18nProvider>
  </React.StrictMode>,
);

startTour(data, window.matchMedia("(prefers-reduced-motion: reduce)").matches, remindOffice);
