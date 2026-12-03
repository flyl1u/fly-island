import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";
import { BUILT_IN_TODO_ICONS, MAX_CUSTOM_TODO_ICONS, MAX_TODO_SVG_BYTES, formatTodoIconCount } from "../../src/features/todos/icons/todoIconSettings.ts";

test("todo reorder migrates unversioned settings and respects versioned choices", () => {
  for (const input of [{}, { enableTodoReorder: false }, { enableTodoReorder: true }]) {
    assert.equal(normalizeSettings(input).enableTodoReorder, true);
    assert.equal(normalizeSettings(input).todoReorderVersion, 1);
  }
  assert.equal(normalizeSettings({ enableTodoReorder: false, todoReorderVersion: 1 }).enableTodoReorder, false);
  assert.equal(normalizeSettings({ enableTodoReorder: true, todoReorderVersion: 1 }).enableTodoReorder, true);
});

test("focus timer accepts only boolean and defaults off", () => {
  for (const value of [undefined, null, 1, "true", {}, false]) {
    assert.equal(normalizeSettings({ todoTimerEnabled: value }).todoTimerEnabled, false);
  }
  assert.equal(normalizeSettings({}).todoTimerEnabled, false);
  assert.equal(normalizeSettings({ todoTimerEnabled: true }).todoTimerEnabled, true);
});

test("todo icon preferences default to G and preserve a custom source when switching styles", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text data-todo-count="true">3</text></svg>';
    for (const todoIconStyle of [...BUILT_IN_TODO_ICONS, "custom"]) {
        const loaded = normalizeSettings({ todoIconStyle, customTodoIconSvg: svg });
        assert.equal(loaded.todoIconStyle, todoIconStyle);
        assert.equal(loaded.customTodoIconSvg, svg);
    }
    assert.equal(normalizeSettings({}).todoIconStyle, "G");
    assert.equal(normalizeSettings({ todoIconStyle: "unknown" }).todoIconStyle, "G");
    const oversized = normalizeSettings({ todoIconStyle: "custom", customTodoIconSvg: "图".repeat(MAX_TODO_SVG_BYTES / 2) });
    assert.equal(oversized.todoIconStyle, "G");
    assert.equal(oversized.customTodoIconSvg, "");
});

test("todo icon library keeps several custom SVGs and migrates a lone saved one", () => {
    const icon = (n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text data-todo-count="true">${n}</text></svg>`;
    assert.deepEqual(normalizeSettings({}).customTodoIconSvgs, []);
    const migrated = normalizeSettings({ todoIconStyle: "custom", customTodoIconSvg: icon(1) });
    assert.deepEqual(migrated.customTodoIconSvgs, [icon(1)]);
    assert.equal(migrated.todoIconStyle, "custom");
    const library = normalizeSettings({ todoIconStyle: "custom", customTodoIconSvg: icon(2), customTodoIconSvgs: [icon(1), icon(2), icon(1), 7, ""] });
    assert.deepEqual(library.customTodoIconSvgs, [icon(2), icon(1)]);
    assert.equal(library.customTodoIconSvg, icon(2));
    const capped = normalizeSettings({ customTodoIconSvgs: Array.from({ length: 20 }, (_, n) => icon(n)) });
    assert.equal(capped.customTodoIconSvgs.length, MAX_CUSTOM_TODO_ICONS);
    const missing = normalizeSettings({ todoIconStyle: "custom", customTodoIconSvg: "", customTodoIconSvgs: [icon(1)] });
    assert.equal(missing.todoIconStyle, "G");
});

test("todo notebooks mark completion and cap three-digit counts", () => {
    assert.deepEqual([0, 1, 10, 99, 100].map(formatTodoIconCount), ["✓", "1", "10", "99", "99+"]);
});
