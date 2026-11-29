import assert from "node:assert/strict";
import { test } from "node:test";
import { matchSettingsQuery, normalizeSearchText, searchSettings } from "../../src/windows/settings/settingsSearch.ts";

const entry = (id, title, kind = "row", category = "general", group) => ({ id, title, kind, category, group });

test("search text ignores case, width and repeated spaces", () => {
  assert.equal(normalizeSearchText("  ＦＯＮＴ   size "), "font size");
});

test("an exact title beats a prefix and a match inside a word", () => {
  const exact = matchSettingsQuery("字体", "字体");
  const prefix = matchSettingsQuery("字体大小", "字体");
  const inside = matchSettingsQuery("岛屿字体大小", "字体");
  assert.ok(exact > prefix);
  assert.ok(prefix > inside);
  assert.equal(matchSettingsQuery("颜色", "字体"), 0);
});

test("every word of a multi-word query has to appear", () => {
  assert.ok(matchSettingsQuery("岛屿字体大小", "字体 大小") > 0);
  assert.equal(matchSettingsQuery("岛屿字体大小", "字体 颜色"), 0);
});

test("Chinese labels match by substring", () => {
  assert.ok(matchSettingsQuery("开机自启动", "启动") > 0);
});

test("results are ordered by score, then shorter titles, with pages first on a tie", () => {
  const entries = [
    entry("row-long", "岛屿字体大小", "row"),
    entry("row-exact", "字体", "row"),
    entry("page", "字体", "page", "appearance"),
    entry("row-prefix", "字体粗细", "row"),
  ];
  assert.deepEqual(
    searchSettings(entries, "字体").map((item) => item.id),
    ["page", "row-exact", "row-prefix", "row-long"],
  );
});

test("a blank query has no results and the limit is respected", () => {
  const entries = [entry("a", "字体"), entry("b", "字体大小")];
  assert.deepEqual(searchSettings(entries, "   "), []);
  assert.equal(searchSettings(entries, "字体", 1).length, 1);
});
