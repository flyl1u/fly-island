import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings.ts";
import * as browserTuck from "../../src/windows/island/browserTuck.ts";
import * as idleCollapse from "../../src/windows/island/idleCollapse.ts";
import * as keepVisible from "../../src/windows/island/keepVisible.ts";
import * as tuckRules from "../../src/windows/island/tuckRules.ts";
import * as islandHold from "../../src/windows/island/islandHold.ts";
import * as todoRotation from "../../src/features/todos/todoRotation.ts";
import * as clipboardShortcut from "../../src/features/clipboard/shortcut.ts";

function compile(relativePath) {
  return ts.transpileModule(
    readFileSync(new URL(relativePath, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
}

const sources = {
  useIslandAutomation: compile("../../src/windows/island/useIslandAutomation.ts"),
  useIslandNavigation: compile("../../src/windows/island/useIslandNavigation.ts"),
  useIslandTucking: compile("../../src/windows/island/useIslandTucking.ts"),
  useIslandTranslation: compile("../../src/windows/island/useIslandTranslation.ts"),
  useIslandKeyboard: compile("../../src/windows/island/useIslandKeyboard.ts"),
  useTranslationIslandShortcut: compile("../../src/features/translation/useTranslationIslandShortcut.ts"),
  useOutsideClick: compile("../../src/windows/island/useOutsideClick.ts"),
  useTuckPeek: compile("../../src/windows/island/useTuckPeek.ts"),
};

/**
 * Mounts the real island navigation, browser auto-tuck, translation shortcut, and keyboard
 * controllers together with simulated native hover, shortcut, focus-loss, and outside-click events.
 */
function mountControllers(settingOverrides = {}) {
  let now = 1_000;
  let seq = 0;
  let cursor = 0;
  let dirty = false;
  const slots = [];
  const timers = new Map();
  let pending = [];
  const diagnostics = [];
  const hoverListeners = new Set();
  const translationShortcutListeners = new Set();
  const outsideClickListeners = new Set();
  let outsideClickWatching = false;
  let clipboardIslandShows = 0;
  let settings = { ...DEFAULT_SETTINGS, browserAutoTuck: true, browserAutoTuckCollapseOnLeave: true, ...settingOverrides };
  let browserOnIslandMonitor = false;
  let gameHolds = false;
  let hasMessagePreview = false;
  let nav;

  const browserWindow = new EventTarget();
  const removeEventListener = browserWindow.removeEventListener.bind(browserWindow);
  browserWindow.removeEventListener = (type, listener, capture) =>
    removeEventListener(type, listener, { capture: capture === true });
  browserWindow.setTimeout = (callback, delay = 0) => {
    const id = ++seq;
    timers.set(id, { at: now + delay, callback });
    return id;
  };
  browserWindow.clearTimeout = (id) => timers.delete(id);
  const document = { hidden: false, activeElement: null };
  class StubElement {}
  const prevHtmlElement = globalThis.HTMLElement;
  if (typeof globalThis.HTMLElement === "undefined") globalThis.HTMLElement = StubElement;

  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next) => {
        const updated = typeof next === "function" ? next(slots[index]) : next;
        if (!Object.is(updated, slots[index])) { slots[index] = updated; dirty = true; }
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(fn) { return fn; },
    useLayoutEffect(effect, deps) { react.useEffect(effect, deps); },
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || !deps || deps.some((dep, i) => !Object.is(dep, previous.deps?.[i]))) {
        pending.push(() => {
          previous?.cleanup?.();
          slots[index] = { deps, cleanup: effect() };
        });
      }
    },
  };

  const sandbox = {
    window: browserWindow,
    document,
    Date: { now: () => now },
    console,
  };
  const load = (key, deps) => {
    const exports = {};
    runInNewContext(sources[key], { ...sandbox, exports, require: (id) => deps[id] });
    return exports;
  };

  const islandApi = {
    listenIslandHover: (cb) => {
      hoverListeners.add(cb);
      return Promise.resolve(() => hoverListeners.delete(cb));
    },
    listenIslandOutsideClick: (cb) => {
      outsideClickListeners.add(cb);
      return Promise.resolve(() => outsideClickListeners.delete(cb));
    },
    setIslandOutsideClickWatch: (watch) => {
      outsideClickWatching = watch;
      return Promise.resolve();
    },
  };
  const diagApi = { logDiagnostic: (category, name, data) => diagnostics.push({ category, name, data }) };
  const automation = load("useIslandAutomation", {
    react,
    "../../features/todos/todoRotation": todoRotation,
    "../../features/diagnostics/api": diagApi,
    "./browserTuck": browserTuck,
  });
  const outsideClickMod = load("useOutsideClick", { react, "./api": islandApi });
  const tuckPeekMod = load("useTuckPeek", {
    react,
    "./api": islandApi,
    "./useHoverExpand": { isEditingText: () => false },
    "../../lib/islandPicker": { isIslandPickerOpen: () => false },
    "./islandHold": islandHold,
  });
  const navMod = load("useIslandNavigation", {
    react,
    "../clipboard/api": { openDetachedClipboardHistory: () => false },
    "../../features/clipboard/api": { showClipboardHistoryIsland: () => { clipboardIslandShows++; return Promise.resolve(); } },
    "./lastPage": { loadLastPage: () => "todo", saveLastPage: () => {} },
    "./useModeDiagnostics": { useModeDiagnostics: () => () => {} },
    "./islandHold": islandHold,
  });
  const tuckingMod = load("useIslandTucking", {
    react,
    "./api": islandApi,
    "./idleCollapse": idleCollapse,
    "./keepVisible": keepVisible,
    "../../features/diagnostics/api": diagApi,
    "./tuckRules": tuckRules,
    "./useIslandAutomation": automation,
    "./browserTuck": browserTuck,
    "./useHoverExpand": { isEditingText: () => false },
    "./useTuckPeek": tuckPeekMod,
    "./useOutsideClick": outsideClickMod,
    "../../lib/islandPicker": { isIslandPickerOpen: () => false, useIslandPickerOpen: () => false },
  });
  const translationShortcutMod = load("useTranslationIslandShortcut", {
    react,
    "./api": {
      listenTranslationIslandShortcut: (cb) => {
        translationShortcutListeners.add(cb);
        return Promise.resolve(() => translationShortcutListeners.delete(cb));
      },
    },
  });
  const translationMod = load("useIslandTranslation", {
    react,
    "../../features/translation/api": { toggleTranslationWindow: () => Promise.resolve() },
    "../../features/translation/useTranslationEnabled": { useTranslationEnabled: () => true },
    "../../features/translation/useTranslationIslandShortcut": translationShortcutMod,
  });
  const keyboardMod = load("useIslandKeyboard", {
    react,
    "../../features/clipboard/shortcut": clipboardShortcut,
  });

  const activity = {
    agentVisualState: "idle",
    activeAgentSessionCount: 0,
    collapsedItem: "todo",
    songPlaying: false,
    activeTodoId: null,
    timer: null,
    hasUnseenMessages: false,
  };

  function render() {
    let passes = 0;
    do {
      if (++passes > 25) throw new Error("Too many render passes");
      dirty = false;
      cursor = 0;
      pending = [];
      nav = navMod.useIslandNavigation();
      tuckingMod.useIslandTucking({
        settings,
        navigation: nav,
        hasMessagePreview,
        activity,
        gameHolds,
        browserOnIslandMonitor,
      });
      translationMod.useIslandTranslation(true, true, nav.mode, nav.page, nav.openIslandPage, nav.collapseIsland);
      keyboardMod.useIslandKeyboard(true, "Ctrl+Shift+V", nav.toggleClipboardHistory, nav.collapseIsland);
      pending.forEach((commit) => commit());
    } while (dirty);
  }

  render();

  return {
    get state() { return { mode: nav.mode, page: nav.page, isTucked: nav.isTucked, tuckSource: nav.tuckSource }; },
    get outsideClickWatching() { return outsideClickWatching; },
    get clipboardIslandShows() { return clipboardIslandShows; },
    get diagnostics() { return diagnostics; },
    setBrowser(onMonitor) { browserOnIslandMonitor = onMonitor; render(); },
    setSettings(patch) { settings = { ...settings, ...patch }; render(); },
    triggerClipboardShortcut() { now += 300; nav.toggleClipboardHistory(); render(); },
    triggerTranslationShortcut() { translationShortcutListeners.forEach((cb) => cb()); render(); },
    openPage(page, reason = "click") { nav.openIslandPage(page, reason); render(); },
    emitHover(inside) { hoverListeners.forEach((cb) => cb(inside)); render(); },
    emitFocusLost() { nav.collapseIsland("focus_lost"); render(); },
    emitOutsideClick() { outsideClickListeners.forEach((cb) => cb()); render(); },
    pressEscape() {
      const event = new Event("keydown");
      event.key = "Escape";
      browserWindow.dispatchEvent(event);
      render();
    },
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
        render();
      }
      now = end;
    },
    unmount() {
      slots.forEach((slot) => slot?.cleanup?.());
      if (prevHtmlElement === undefined) delete globalThis.HTMLElement;
      else globalThis.HTMLElement = prevHtmlElement;
    },
  };
}

test("clipboard shortcut stays expanded over a foreground browser while cursor has not entered", () => {
  const app = mountControllers();
  app.setBrowser(true);
  assert.deepEqual(app.state, { mode: "collapsed", page: "todo", isTucked: true, tuckSource: "browser" });

  app.triggerClipboardShortcut();
  assert.deepEqual(app.state, { mode: "expanded", page: "clipboard", isTucked: false, tuckSource: null });
  assert.equal(app.clipboardIslandShows, 1);

  // Escape cancels the summoned panel and browser auto-tuck resumes.
  app.pressEscape();
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: true, tuckSource: "browser" });

  // Pressing the shortcut again opens it, and a second press toggles it closed and tucks back.
  app.triggerClipboardShortcut();
  assert.deepEqual(app.state, { mode: "expanded", page: "clipboard", isTucked: false, tuckSource: null });
  app.triggerClipboardShortcut();
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: true, tuckSource: "browser" });
  app.unmount();
});

test("translation shortcut stays expanded over a foreground browser and tucks back on toggle, focus loss, or outside click", () => {
  const app = mountControllers();
  app.setBrowser(true);
  assert.equal(app.state.isTucked, true);

  app.triggerTranslationShortcut();
  assert.deepEqual(app.state, { mode: "expanded", page: "translation", isTucked: false, tuckSource: null });
  assert.equal(app.outsideClickWatching, true);

  // Clicking back on the browser (focus_lost) collapses and tucks back.
  app.emitFocusLost();
  assert.deepEqual(app.state, { mode: "collapsed", page: "translation", isTucked: true, tuckSource: "browser" });
  assert.equal(app.outsideClickWatching, false);

  // Even when focus did not move to the island, an outside click still dismisses and tucks back.
  app.triggerTranslationShortcut();
  assert.equal(app.state.mode, "expanded");
  assert.equal(app.outsideClickWatching, true);
  app.emitOutsideClick();
  assert.deepEqual(app.state, { mode: "collapsed", page: "translation", isTucked: true, tuckSource: "browser" });

  // Second translation shortcut toggles closed and tucks back.
  app.triggerTranslationShortcut();
  assert.equal(app.state.mode, "expanded");
  app.triggerTranslationShortcut();
  assert.deepEqual(app.state, { mode: "collapsed", page: "translation", isTucked: true, tuckSource: "browser" });
  app.unmount();
});

test("entering and then leaving a shortcut-summoned panel tucks back, and a later shortcut still works", () => {
  const app = mountControllers();
  app.setBrowser(true);
  app.triggerClipboardShortcut();
  assert.equal(app.state.mode, "expanded");
  assert.equal(app.outsideClickWatching, true);

  // Cursor enters the island: stays expanded and stops polling outside clicks.
  app.emitHover(true);
  assert.equal(app.state.mode, "expanded");
  assert.equal(app.state.isTucked, false);
  assert.equal(app.outsideClickWatching, false);

  // Cursor truly leaves the island: browser auto-tuck resumes and tucks back.
  app.emitHover(false);
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: true, tuckSource: "browser" });

  // Summoning again without hovering must work cleanly on the next press.
  app.triggerClipboardShortcut();
  assert.deepEqual(app.state, { mode: "expanded", page: "clipboard", isTucked: false, tuckSource: null });
  app.unmount();
});

test("normal browser auto-tuck and collapseOnLeave=false behavior remain intact", () => {
  const app = mountControllers();
  // Normal hover-expanded island tucks immediately when browser comes front and cursor leaves.
  app.setBrowser(true);
  app.emitHover(true);
  app.openPage("todo", "hover");
  assert.equal(app.state.mode, "expanded");
  app.emitHover(false);
  assert.deepEqual(app.state, { mode: "collapsed", page: "todo", isTucked: true, tuckSource: "browser" });

  // Switching between clipboard and translation shortcuts while unhovered stays open.
  app.triggerClipboardShortcut();
  app.triggerTranslationShortcut();
  assert.deepEqual(app.state, { mode: "expanded", page: "translation", isTucked: false, tuckSource: null });
  app.pressEscape();
  assert.equal(app.state.isTucked, true);

  // When collapseOnLeave is false, cancelling returns to collapsed without forcing a re-tuck.
  app.setSettings({ browserAutoTuckCollapseOnLeave: false });
  app.triggerClipboardShortcut();
  assert.equal(app.state.mode, "expanded");
  app.pressEscape();
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: false, tuckSource: null });
  app.unmount();
});

test("pre-existing shortcut panel still tucks when a browser later comes to front, and leaving a browser keeps a summoned panel open", () => {
  const app = mountControllers();
  // Opened by shortcut before any browser is foregrounded.
  app.triggerClipboardShortcut();
  assert.equal(app.state.mode, "expanded");
  assert.equal(app.state.isTucked, false);

  // Browser arrives on the island monitor while cursor is not over the panel: normal auto-tuck runs.
  app.setBrowser(true);
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: true, tuckSource: "browser" });

  // Summoned over an active browser, then browser leaves foreground: panel stays expanded.
  app.triggerTranslationShortcut();
  assert.equal(app.state.mode, "expanded");
  app.setBrowser(false);
  assert.deepEqual(app.state, { mode: "expanded", page: "translation", isTucked: false, tuckSource: null });

  // Hovering into a summoned panel, cancelling with Escape while hovering, then leaving tucks back.
  app.setBrowser(true);
  assert.equal(app.state.isTucked, true);
  app.triggerClipboardShortcut();
  app.emitHover(true);
  app.pressEscape();
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: false, tuckSource: null });
  app.emitHover(false);
  assert.deepEqual(app.state, { mode: "collapsed", page: "clipboard", isTucked: true, tuckSource: "browser" });
  app.unmount();
});
