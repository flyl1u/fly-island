import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DEFAULT_LOCAL_PREFERENCES } from "../../src/features/local-disk/types.ts";
import { normalizePreferences } from "../../src/features/local-disk/storage.ts";

test("local file rows default to a compact five and stay within 3..20", () => {
  assert.equal(DEFAULT_LOCAL_PREFERENCES.maxRows, 5);
  for (const value of [undefined, null, {}, { maxRows: "8" }, { maxRows: NaN }, { maxRows: Infinity }]) {
    assert.equal(normalizePreferences(value).maxRows, 5);
  }
  assert.equal(normalizePreferences({ maxRows: 1 }).maxRows, 3);
  assert.equal(normalizePreferences({ maxRows: 99 }).maxRows, 20);
  assert.equal(normalizePreferences({ maxRows: 8.6 }).maxRows, 9);
});

test("the settings row writes through the store so the stepper updates", () => {
  // storage.ts's savePreferences only writes localStorage; the `storage` event
  // does not fire in the same document, so the displayed number never changed.
  // store.ts's setPreferences updates subscribers and persists in one step.
  const source = readFileSync(
    new URL("../../src/features/disk-management/DiskManagementSettingsGroup.tsx", import.meta.url), "utf8");
  assert.ok(source.includes("setLocalPreferences({ maxRows })"));
  assert.ok(!source.includes("saveLocalPreferences"));
  const barrel = readFileSync(new URL("../../src/features/local-disk/index.ts", import.meta.url), "utf8");
  assert.ok(barrel.includes('setPreferences as setLocalPreferences } from "./store.ts"'));
});
