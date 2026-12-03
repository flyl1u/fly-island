import test from "node:test";
import { FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults.ts";
import { loadSettings, migrateMusicPageStyle, MUSIC_PAGE_STYLE_MIGRATION_KEY, saveSettings, STORAGE_KEY } from "../../src/features/appearance/storage.ts";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/features/appearance/settings.ts";

test("legacy normalization still accepts both styles and falls back to classic", () => {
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

test("new profiles use vinyl", (t) => {
  const storage = testStorage(t);
  migrateMusicPageStyle();
  assert.equal(FIRST_LAUNCH_SETTINGS.musicPageStyle, "vinyl");
  assert.equal(loadSettings().musicPageStyle, "vinyl");
  assert.equal(storage.get(MUSIC_PAGE_STYLE_MIGRATION_KEY), "1");
});

test("upgrading a saved classic style switches to vinyl once and preserves later choices", (t) => {
  const storage = testStorage(t, { musicPageStyle: "classic", lyricsOnline: false });
  migrateMusicPageStyle();
  assert.deepEqual(JSON.parse(storage.get(STORAGE_KEY)), { musicPageStyle: "vinyl", lyricsOnline: false });
  assert.equal(storage.get(MUSIC_PAGE_STYLE_MIGRATION_KEY), "1");
  const migrated = loadSettings();
  assert.equal(migrated.musicPageStyle, "vinyl");
  assert.equal(migrated.lyricsOnline, false);
  assert.ok(saveSettings({ ...migrated, musicPageStyle: "classic" }));
  migrateMusicPageStyle();
  assert.equal(loadSettings().musicPageStyle, "classic");
});

function testStorage(t, saved) {
  const data = new Map(saved ? [[STORAGE_KEY, JSON.stringify(saved)]] : []);
  globalThis.window = { localStorage: {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
  } };
  t.after(() => { delete globalThis.window; });
  return data;
}
