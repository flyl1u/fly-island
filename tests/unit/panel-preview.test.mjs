import assert from "node:assert/strict";
import test from "node:test";
import { parsePanelPreview, PREVIEW_IDLE_MS } from "../../src/windows/settings/panelPreview.ts";
import { panelPreviewPage, previewCollapsedWidth, previewTarget, shouldRestorePreview } from "../../src/windows/island/panelPreviewPlan.ts";
import { appearancePreviewMode, featurePreviewMode } from "../../src/windows/settings/appearancePreview.ts";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings.ts";

const original = { mode: "expanded", page: "todo", isTucked: false, retractsAfterPeek: true, peekRetractDelayMs: 500 };
const idle = { hovering: false, interacted: false, blocked: false };
const pageModes = { todoPanel: "todo", agentsPanel: "agents", batteryPanel: "battery", offWorkCountdownPanel: "offWorkCountdown", musicPanel: "music" };
const modes = ["expanded", "collapsed", "tucked", "lyrics", "todoIcon", "collapsedMin", "collapsedMax", "centeredClock", "message", ...Object.keys(pageModes)];

test("appearance controls preview their affected shape, with no requests for unchanged or behavioral data", () => {
  for (const patch of [{ topEdgeShoulders: true }, { topEdgeShoulderSize: 20 }, { opacity: 80 }, { pulseColor: "#123456" }, { collapsedLayout: [...DEFAULT_SETTINGS.collapsedLayout].reverse() }]) {
    assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, ...patch }), "collapsed");
  }
  for (const patch of [{ islandFontPercent: 110 }, { expandedScale: 1.2 }, { pageButtonStyle: "capsule" }, { fontFamily: "pixel" }]) {
    assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, ...patch }), "expanded");
  }
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, collapsedLayout: [...DEFAULT_SETTINGS.collapsedLayout] }), null);
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, pageOrder: [...DEFAULT_SETTINGS.pageOrder].reverse() }), null);
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, pageDrawer: ["music"] }), null);
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, barMaxIcons: 4 }), null);
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, autoTuck: false }), null);
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, tuckStyle: "edge" }), "tucked");
  assert.equal(appearancePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, tuckEdgeHeight: DEFAULT_SETTINGS.tuckEdgeHeight + 1 }), "tucked");
});

test("old and new preview messages only count while fresh", () => {
  for (const mode of modes) {
    for (const age of [0, 1, 1999]) {
      assert.deepEqual(parsePanelPreview(JSON.stringify({ mode, requestedAt: 10000 - age }), 10000), { mode });
    }
    for (const age of [-1, 2000, 5000]) {
      assert.equal(parsePanelPreview(JSON.stringify({ mode, requestedAt: 10000 - age }), 10000), null);
    }
  }
  for (const value of [null, "null", "[]", '"expanded"', "{bad", '{"mode":"tucked"}', '{"mode":"other","requestedAt":10000}']) {
    assert.equal(parsePanelPreview(value, 10000), null);
  }
  assert.equal(PREVIEW_IDLE_MS, 2500);
});

test("only the bound previews accept an explicit integer width within the settings limits", () => {
  const parse = (mode, width) => parsePanelPreview(JSON.stringify({ mode, requestedAt: 10000, width }), 10000);
  assert.deepEqual(parse("collapsedMin", 160), { mode: "collapsedMin", width: 160 });
  assert.deepEqual(parse("collapsedMax", 720), { mode: "collapsedMax", width: 720 });
  for (const value of [159, 721, 200.5, "220", null, NaN, Infinity]) {
    assert.equal(parse("collapsedMin", value), null);
  }
  assert.equal(parse("collapsed", 220), null);
});

test("auto width previews take a draft bound over saved settings, without changing normal width", () => {
  const settings = { collapsedAutoWidth: true, collapsedAutoWidthMin: 200, collapsedAutoWidthMax: 500 };
  assert.equal(previewCollapsedWidth({ mode: "collapsedMin" }, settings), 200);
  assert.equal(previewCollapsedWidth({ mode: "collapsedMax" }, settings), 500);
  assert.equal(previewCollapsedWidth({ mode: "collapsedMin", width: 530 }, settings), 530);
  assert.equal(previewCollapsedWidth({ mode: "collapsedMax", width: 180 }, settings), 180);
  assert.equal(previewCollapsedWidth({ mode: "collapsedMin", width: 300 }, { ...settings, collapsedAutoWidth: false }), undefined);
  assert.equal(previewCollapsedWidth({ mode: "collapsed" }, settings), undefined);
  assert.equal(previewCollapsedWidth(null, settings), undefined);
});

test("feature appearance requests target their own content without duplicating lyric-width requests", () => {
  for (const [key, value, mode] of [
    ["todoVisibleRows", DEFAULT_SETTINGS.todoVisibleRows + 1, "todoPanel"],
    ["todoScrollSpeed", DEFAULT_SETTINGS.todoScrollSpeed + 1, "todoIcon"],
    ["agentVisibleRows", DEFAULT_SETTINGS.agentVisibleRows + 1, "agentsPanel"],
    ["musicPageStyle", "vinyl", "musicPanel"],
    ["musicWaveformPlayingOnly", !DEFAULT_SETTINGS.musicWaveformPlayingOnly, "collapsed"],
    ["lyricMarquee", !DEFAULT_SETTINGS.lyricMarquee, "lyrics"],
    ["messageExpandMaxWidth", DEFAULT_SETTINGS.messageExpandMaxWidth + 20, "message"],
    ["translationShowInBar", false, "expanded"],
    ["fileShelfBarMode", "whenFiles", "expanded"],
    ["collapsedLyricsWidth", 340, undefined],
    ["messageExpandSeconds", DEFAULT_SETTINGS.messageExpandSeconds + 1, undefined],
  ]) {
    assert.equal(featurePreviewMode(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, [key]: value }), mode);
  }
});

test("preview target never changes the saved page or mutates the starting state", () => {
  for (const mode of modes) {
    const target = previewTarget(mode, original);
    assert.equal(target.page, "todo");
    assert.equal(panelPreviewPage(mode), pageModes[mode]);
    assert.equal(target.mode, mode === "expanded" || pageModes[mode] ? "expanded" : "collapsed");
    assert.equal(target.isTucked, mode === "tucked");
    assert.equal(target.retractsAfterPeek, false);
  }
  assert.equal(original.mode, "expanded");
  assert.equal(original.retractsAfterPeek, true);
});

test("restore only while idle, unblocked and still in the preview target", () => {
  const target = previewTarget("tucked", original);
  assert.equal(shouldRestorePreview(target, target, idle), true);
  for (const key of Object.keys(idle)) {
    assert.equal(shouldRestorePreview(target, target, { ...idle, [key]: true }), false);
  }
  for (const patch of [{ page: "music" }, { isTucked: false }, { mode: "expanded" }]) {
    assert.equal(shouldRestorePreview(target, { ...target, ...patch }, idle), false);
  }
});
