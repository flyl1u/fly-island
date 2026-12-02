import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SETTINGS,
  glassCaptureBlur,
  hexToRgba,
  isSameSettings,
  normalizeSettings,
  withAppearanceFrom,
} from "../../src/features/appearance/settings.ts";
import {
  COLLAPSED_TEXT_DEFAULT_MIGRATION_KEY,
  STORAGE_KEY,
  loadSettings,
} from "../../src/features/appearance/storage.ts";
import { localIslandFontStyle } from "../../src/features/appearance/localFont.ts";

test("installed fonts preserve legacy modes and safely fall back for missing glyphs", () => {
  const custom = normalizeSettings({ fontFamily: "local", localFontFamily: "  Microsoft YaHei  " });
  assert.equal(custom.fontFamily, "local");
  assert.equal(custom.localFontFamily, "Microsoft YaHei");
  assert.deepEqual(localIslandFontStyle(custom), {
    "--font-ui": '"Microsoft YaHei", var(--font-system)',
    "--island-font-family": '"Microsoft YaHei", var(--font-system)',
    fontFamily: "var(--island-font-family)",
  });
  const quoted = normalizeSettings({ fontFamily: "local", localFontFamily: 'Family", Something' });
  assert.equal(localIslandFontStyle(quoted)["--font-ui"], String.raw`"Family\", Something", var(--font-system)`);
  assert.equal(localIslandFontStyle(normalizeSettings({ fontFamily: "local", localFontFamily: "invalid\nfont" })), undefined);
  assert.equal(localIslandFontStyle(normalizeSettings({ fontFamily: "pixel" })), undefined);
  assert.equal(withAppearanceFrom(custom, DEFAULT_SETTINGS).localFontFamily, "");
});

test("browser-tucked hover defaults to a 0.65 second dwell and preserves saved hundredths", () => {
  // Off until chosen (the contributor's version defaulted on and would tuck every island).
  assert.equal(DEFAULT_SETTINGS.browserAutoTuck, false);
  assert.equal(DEFAULT_SETTINGS.browserAutoTuckDelaySeconds, 0.65);
  assert.equal(DEFAULT_SETTINGS.browserAutoTuckClickToOpen, false);
  assert.equal(DEFAULT_SETTINGS.browserAutoTuckCollapseOnLeave, true);
  assert.equal(normalizeSettings({}).browserAutoTuckDelaySeconds, 0.65);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 0.65 }).browserAutoTuckDelaySeconds, 0.65);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 2.5 }).browserAutoTuckDelaySeconds, 2.5);
  assert.equal(normalizeSettings({ browserAutoTuck: false, browserAutoTuckDelaySeconds: 7.26 }).browserAutoTuck, false);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 7.26 }).browserAutoTuckDelaySeconds, 7.26);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: -10 }).browserAutoTuckDelaySeconds, 0);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 100 }).browserAutoTuckDelaySeconds, 10);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: Number.NaN }).browserAutoTuckDelaySeconds, 0.65);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 1.239 }).browserAutoTuckDelaySeconds, 1.24);
  assert.equal(normalizeSettings({ browserAutoTuckClickToOpen: true }).browserAutoTuckClickToOpen, true);
  assert.equal(normalizeSettings({ browserAutoTuckClickToOpen: "true" }).browserAutoTuckClickToOpen, false);
  assert.equal(normalizeSettings({}).browserAutoTuckCollapseOnLeave, true);
  assert.equal(normalizeSettings({ browserAutoTuckCollapseOnLeave: false }).browserAutoTuckCollapseOnLeave, false);
  assert.equal(normalizeSettings({ browserAutoTuckCollapseOnLeave: "false" }).browserAutoTuckCollapseOnLeave, true);
  assert.equal(normalizeSettings({ browserAutoTuckDelaySeconds: 0.25 }).browserAutoTuckDelaySeconds, 0.25);
});

test("tucked style defaults to line and rejects unknown saved values", () => {
  assert.equal(DEFAULT_SETTINGS.tuckStyle, "line");
  for (const value of [undefined, null, "", "unknown", "LINE", 1, true, {}]) {
    assert.equal(normalizeSettings({ tuckStyle: value }).tuckStyle, "line");
  }
  assert.equal(normalizeSettings(null).tuckStyle, "line");
  for (const tuckStyle of ["edge", "line", "hidden"]) {
    assert.equal(normalizeSettings({ tuckStyle }).tuckStyle, tuckStyle);
  }
});

function withStorage(entries, run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map(entries);
  const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, crypto: globalThis.crypto } });
  try {
    run(values);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
}


test("hex colors convert to rgba and invalid input falls back to the pulse color", () => {
  assert.equal(hexToRgba("#2F2F37", 0.5), "rgba(47, 47, 55, 0.5)");
  assert.equal(hexToRgba("nope", 1), "rgba(58, 228, 137, 1)");
});

test("settings are clamped and legacy fields are migrated", () => {
  const normalized = normalizeSettings({
    opacity: 10,
    glassIntensity: 999,
    sizeScale: 1.2,
    taskTitleColor: "#123456",
    appearanceMode: "neon",
    fontFamily: "pixel",
  });
  assert.equal(normalized.opacity, 50);
  assert.equal(normalized.glassIntensity, 100);
  assert.equal(normalized.collapsedScale, 1.2);
  assert.equal(normalized.taskTextColor, "#123456");
  assert.equal(normalized.material, "classic");
  assert.equal(normalized.fontFamily, "pixel");
  assert.equal(normalized.topEdgeLayoutVersion, 1);
  // The old default scale pair moves to the default it moved to back then.
  assert.equal(normalizeSettings({ collapsedScale: 0.81, expandedScale: 0.88 }).collapsedScale, 0.82);
});

test("the expanded size is a scale from 0.85 to 1.2; the three sizes of 3.0.0 keep their value", () => {
  assert.equal(DEFAULT_SETTINGS.expandedScale, 1);
  assert.equal(normalizeSettings({}).expandedScale, 1);
  // Small, medium and large as 3.0.0 stored them.
  assert.equal(normalizeSettings({ expandedScale: 0.9 }).expandedScale, 0.9);
  assert.equal(normalizeSettings({ expandedScale: 1 }).expandedScale, 1);
  assert.equal(normalizeSettings({ expandedScale: 1.1 }).expandedScale, 1.1);
  // Anything on the slider, to the hundredth.
  assert.equal(normalizeSettings({ expandedScale: 0.97 }).expandedScale, 0.97);
  assert.equal(normalizeSettings({ expandedScale: 1.0449 }).expandedScale, 1.04);
  // Older scales (0.75–1.4) come within the range; a non-number is the default.
  assert.equal(normalizeSettings({ expandedScale: 0.75 }).expandedScale, 0.85);
  assert.equal(normalizeSettings({ expandedScale: 1.3 }).expandedScale, 1.2);
  assert.equal(normalizeSettings({ expandedScale: "big" }).expandedScale, 1);
  assert.equal(normalizeSettings({ expandedScale: null }).expandedScale, 1);
});

test("notch dimensions and text size have independent defaults, bounds and reset", () => {
  const older = normalizeSettings({ collapsedScale: 1.25, expandedScale: 0.95, positionLocked: true });
  assert.equal(older.collapsedAutoWidth, true);
  assert.equal(older.collapsedWidth, 340);
  assert.equal(older.collapsedHeight, 38);
  assert.equal(older.islandFontPercent, 100);
  const custom = normalizeSettings({ ...older, collapsedAutoWidth: false, collapsedWidth: 250.5, collapsedHeight: 80, islandFontPercent: 117 });
  assert.deepEqual([custom.collapsedAutoWidth, custom.collapsedWidth, custom.collapsedHeight, custom.islandFontPercent], [false, 251, 60, 115]);
  assert.deepEqual([custom.collapsedScale, custom.expandedScale], [1.25, 0.95]);
  const invalid = normalizeSettings({ collapsedWidth: null, collapsedHeight: "", islandFontPercent: Infinity });
  assert.deepEqual([invalid.collapsedWidth, invalid.collapsedHeight, invalid.islandFontPercent], [340, 38, 100]);
  const reset = withAppearanceFrom(custom, DEFAULT_SETTINGS);
  assert.deepEqual([reset.collapsedAutoWidth, reset.collapsedWidth, reset.collapsedHeight, reset.islandFontPercent], [true, 340, 38, 100]);
  assert.equal(reset.positionLocked, true);
});

test("quota rings default to all sources and migrate the old session switches once", () => {
  assert.deepEqual(normalizeSettings({}).agentQuotaSources, ["claudeCode", "codex", "dsh", "workbuddy", "kimiCode", "zcode", "antigravity", "relay"]);
  assert.deepEqual(normalizeSettings({ agentShowDsh: false }).agentQuotaSources, ["claudeCode", "codex", "workbuddy", "kimiCode", "zcode", "antigravity", "relay"]);
  assert.deepEqual(normalizeSettings({ agentShowCodex: false, agentShowClaudeCode: false }).agentQuotaSources, ["dsh", "workbuddy", "kimiCode", "zcode", "antigravity", "relay"]);
  const optedIn = normalizeSettings({ agentShowDsh: false, agentShowAntigravity: true, agentQuotaSources: ["workbuddy", "dsh", "dsh", "unknown"] });
  assert.deepEqual(optedIn.agentQuotaSources, ["dsh", "workbuddy"]);
  assert.equal(optedIn.agentShowDsh, false);
  assert.deepEqual(normalizeSettings({ agentQuotaSources: [] }).agentQuotaSources, []);
  assert.deepEqual(withAppearanceFrom(optedIn, DEFAULT_SETTINGS).agentQuotaSources, ["dsh", "workbuddy"]);
});

test("options no longer in Settings load as their defaults, whatever was saved", () => {
  const saved = {
    marginY: 48,
    islandMonitor: "cursor",
    maxPanelHeight: 320,
    pulseBrightness: 140,
    todoBackgroundColor: "#ffeeaa",
    showTitle: true,
    showCollapsedText: false,
    enableTodoReorder: true,
    autoTuckSeconds: 90,
    autoTuckRetract: false,
    autoTuckRetractDelayMs: 2_000,
    revealOnMessage: false,
    hoverExpandDelayMs: 600,
    hoverCollapseDelayMs: 900,
    minimizeAction: "tray",
    tuckedHoverAction: "expand",
    translationTarget: "window",
    shelfExpandOnDrop: false,
    shelfRemoveMissing: false,
    shelfRemoveAfterDragOut: false,
    shelfMaxItems: 20,
    shelfDoubleClick: "reveal",
    shelfShowCount: false,
    gameAutoTuck: true,
    agentHostDisplay: "both",
    agentSessionHours: 24,
    agentHideFinished: true,
    agentShowElapsed: true,
    agentAlertStarted: "off",
    agentAlertFailed: false,
    agentAlertSeconds: 30,
    agentRemindSeconds: 0,
    agentQuotaAlertPercent: 0,
  };
  const normalized = normalizeSettings(saved);
  for (const key of Object.keys(saved)) assert.deepEqual(normalized[key], DEFAULT_SETTINGS[key], key);
});

test("the open corner radius and shape are settings again, kept within Rust's range", () => {
  assert.equal(normalizeSettings({}).islandCornerRadius, 42);
  assert.equal(normalizeSettings({ islandCornerRadius: 30 }).islandCornerRadius, 30);
  assert.equal(normalizeSettings({ islandCornerRadius: 99 }).islandCornerRadius, 96);
  assert.equal(normalizeSettings({ islandCornerRadius: "x" }).islandCornerRadius, 42);
  assert.equal(normalizeSettings({ islandCornerShape: "round" }).islandCornerShape, "round");
  assert.equal(normalizeSettings({ islandCornerShape: "oval" }).islandCornerShape, "squircle");
});

test("the collapsed corners are a setting of their own; older settings keep the 12 / 30 ratio", () => {
  assert.equal(normalizeSettings({}).collapsedCornerRadius, 16.8);
  assert.equal(DEFAULT_SETTINGS.collapsedCornerRadius, 16.8);
  assert.equal(normalizeSettings({ islandCornerRadius: 30 }).collapsedCornerRadius, 12);
  assert.equal(normalizeSettings({ islandCornerRadius: 30, collapsedCornerRadius: 9 }).collapsedCornerRadius, 9);
  assert.equal(normalizeSettings({ collapsedCornerRadius: 99 }).collapsedCornerRadius, 40);
  assert.equal(normalizeSettings({ islandCornerRadius: 48, collapsedCornerRadius: 6 }).islandCornerRadius, 48);
});

test("glass blur, the edge tuck strip and closing the clipboard on blur keep their defaults for older settings", () => {
  const older = normalizeSettings({});
  assert.equal(older.glassBlur, 60);
  assert.equal(older.tuckEdgeHeight, 10);
  assert.equal(older.clipboardCloseOnBlur, false);
  assert.equal(normalizeSettings({ glassBlur: 150 }).glassBlur, 100);
  assert.equal(normalizeSettings({ glassBlur: 0 }).glassBlur, 30);
  assert.equal(normalizeSettings({ tuckEdgeHeight: 1 }).tuckEdgeHeight, 3);
  assert.equal(normalizeSettings({ clipboardCloseOnBlur: "yes" }).clipboardCloseOnBlur, false);
  assert.equal(normalizeSettings({ clipboardCloseOnBlur: true }).clipboardCloseOnBlur, true);
});

test("the options still in Settings are read back and fall back for older settings", () => {
  const older = normalizeSettings({});
  assert.equal(older.expandTrigger, "click");
  assert.equal(older.autoTuck, true);
  assert.equal(normalizeSettings({ expandTrigger: "hover" }).expandTrigger, "hover");
  assert.equal(normalizeSettings({ expandTrigger: "doubleClick" }).expandTrigger, "click");
  assert.equal(normalizeSettings({ autoTuck: true }).autoTuck, true);
  assert.equal(older.gameDoNotDisturb, true);
  assert.equal(normalizeSettings({ gameDoNotDisturb: false }).gameDoNotDisturb, false);
  assert.equal(normalizeSettings({ gameDoNotDisturb: "no" }).gameDoNotDisturb, true);
  assert.equal(normalizeSettings({ carryOverIncompleteTodos: false }).carryOverIncompleteTodos, false);
  assert.equal(normalizeSettings({ agentAlertWaiting: false, agentAlertCompleted: false }).agentAlertCompleted, false);
  assert.equal(normalizeSettings({ shelfAutoCleanupDays: 7 }).shelfAutoCleanupDays, 7);
  assert.equal(normalizeSettings({ shelfAutoCleanupDays: 3 }).shelfAutoCleanupDays, 0);
  for (const key of [
    "todoEnabled", "musicEnabled", "agentStatusEnabled", "agentTitleEnabled",
    "agentShowClaudeCode", "agentShowCodex", "agentShowDsh",
    "mailEnabled", "shelfEnabled", "translationEnabled",
  ]) {
    assert.equal(older[key], true, key);
    assert.equal(normalizeSettings({ [key]: false })[key], false, key);
    assert.equal(normalizeSettings({ [key]: "no" })[key], true, key);
  }
});

test("dragging files out keeps shelf entries, including settings saved by older versions", () => {
  assert.equal(DEFAULT_SETTINGS.shelfRemoveAfterDragOut, false);
  for (const saved of [undefined, {}, { shelfRemoveAfterDragOut: true }, { shelfRemoveAfterDragOut: false }]) {
    assert.equal(normalizeSettings(saved).shelfRemoveAfterDragOut, false);
  }
});

test("normalizing saved settings keeps the first-launch defaults", () => {
  assert.deepEqual(normalizeSettings(DEFAULT_SETTINGS), DEFAULT_SETTINGS);
  assert.equal(isSameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS }), true);
  assert.equal(isSameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, opacity: 60 }), false);
});

test("first launch stores the collapsed-text migration marker and uses defaults", () => {
  withStorage([], (values) => {
    assert.deepEqual(loadSettings(), DEFAULT_SETTINGS);
    assert.equal(values.get(COLLAPSED_TEXT_DEFAULT_MIGRATION_KEY), "1");
  });
  withStorage([[STORAGE_KEY, JSON.stringify({ opacity: 80 })]], () => {
    assert.equal(loadSettings().opacity, 80);
  });
  withStorage([[STORAGE_KEY, "{broken"]], () => {
    assert.deepEqual(loadSettings(), DEFAULT_SETTINGS);
  });
});

test("taking the appearance from other settings keeps todo and tuck behavior", () => {
  const current = { ...DEFAULT_SETTINGS, opacity: 60, pulseColor: "#123456", carryOverIncompleteTodos: false, autoTuck: false };
  const next = withAppearanceFrom(current, DEFAULT_SETTINGS);
  assert.equal(next.opacity, DEFAULT_SETTINGS.opacity);
  assert.equal(next.pulseColor, DEFAULT_SETTINGS.pulseColor);
  assert.equal(next.carryOverIncompleteTodos, false);
  assert.equal(next.autoTuck, false);
  assert.deepEqual(withAppearanceFrom(DEFAULT_SETTINGS, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
});

test("the material defaults to classic; the old liquid glass mode carries over", () => {
  assert.equal(DEFAULT_SETTINGS.material, "classic");
  assert.equal(normalizeSettings({ appearanceMode: "liquidGlass" }).material, "liquidGlass");
  assert.equal(normalizeSettings({ appearanceMode: "classic" }).material, "classic");
  assert.equal(normalizeSettings({ material: "frostedGlass" }).material, "frostedGlass");
  // A saved material wins over the old field; unknown values fall back to classic.
  assert.equal(normalizeSettings({ material: "classic", appearanceMode: "liquidGlass" }).material, "classic");
  assert.equal(normalizeSettings({ material: "chrome", appearanceMode: "neon" }).material, "classic");
  assert.equal("appearanceMode" in normalizeSettings({ appearanceMode: "liquidGlass" }), false);
});

test("clipboard rows are saved, clamped and independent of appearance presets", () => {
  for (const clipboardVisibleRows of [undefined, null, NaN, Infinity, "8"]) {
    assert.equal(normalizeSettings({ clipboardVisibleRows }).clipboardVisibleRows, 4);
  }
  assert.equal(normalizeSettings({ clipboardVisibleRows: 2 }).clipboardVisibleRows, 3);
  assert.equal(normalizeSettings({ clipboardVisibleRows: 99 }).clipboardVisibleRows, 8);
  const chosen = normalizeSettings({ clipboardVisibleRows: 5.6 });
  assert.equal(chosen.clipboardVisibleRows, 6);
  assert.equal(withAppearanceFrom(chosen, DEFAULT_SETTINGS).clipboardVisibleRows, 6);
});

test("collapsed width range is 160–720 and saved values keep their meaning", () => {
  const width = (value) => normalizeSettings({ collapsedAutoWidth: false, collapsedWidth: value }).collapsedWidth;
  assert.deepEqual([width(100), width(160), width(240), width(480), width(720), width(900)], [160, 160, 240, 480, 720, 720]);
});

test("automatic width limits default to 280–340, stay in range and keep min <= max", () => {
  const limits = (min, max) => {
    const s = normalizeSettings({ collapsedAutoWidthMin: min, collapsedAutoWidthMax: max });
    return [s.collapsedAutoWidthMin, s.collapsedAutoWidthMax];
  };
  assert.deepEqual(limits(undefined, undefined), [280, 340]);
  assert.deepEqual(limits(200, 500), [200, 500]);
  assert.deepEqual(limits(50, 5000), [160, 720]);
  assert.deepEqual(limits(600, 300), [600, 600]);
  assert.deepEqual(limits("x", null), [280, 340]);
  assert.equal(normalizeSettings({}).collapsedAutoWidth, true);
});

test("liquid glass blurs the backdrop less than frosted glass at the same setting", () => {
  assert.equal(glassCaptureBlur("liquidGlass", 60), 45);
  assert.equal(glassCaptureBlur("liquidGlass", 0), 0);
  assert.equal(glassCaptureBlur("frostedGlass", 60), 60);
  assert.equal(glassCaptureBlur("frostedGlass", 100), 100);
});
