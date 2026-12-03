import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/features/appearance/settings.ts";

test("musicPageStyle defaults to classic and normalizes unknown values safely", () => {
  assert.equal(DEFAULT_SETTINGS.musicPageStyle, "classic");
  assert.equal(normalizeSettings(null).musicPageStyle, "classic");
  assert.equal(normalizeSettings(undefined).musicPageStyle, "classic");
  assert.equal(normalizeSettings({}).musicPageStyle, "classic");

  for (const invalid of ["cd", "record", "", null, 1, true, {}, []]) {
    assert.equal(
      normalizeSettings({ musicPageStyle: invalid }).musicPageStyle,
      "classic",
    );
  }

  assert.equal(normalizeSettings({ musicPageStyle: "classic" }).musicPageStyle, "classic");
  assert.equal(normalizeSettings({ musicPageStyle: "vinyl" }).musicPageStyle, "vinyl");
});
