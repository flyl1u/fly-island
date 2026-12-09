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

test("identical quota rows stay distinct and can be found by the tool, section or hidden field label", () => {
  const entries = [
    { ...entry("a", "在 Agent 页显示额度环", "row", "agents", "Claude Code · 额度"), anchor: "builtin:claudeCode", rowAnchor: "quota" },
    { ...entry("b", "在 Agent 页显示额度环", "row", "agents", "MiniMax Code · 额度"), anchor: "package:minimax", rowAnchor: "quota" },
    { ...entry("c", "第三方中转站", "row", "agents", "第三方中转站 · 连接"), anchor: "native:relay", rowAnchor: "accounts", keywords: ["剩余额度 JSON 路径"] },
  ];
  assert.deepEqual(searchSettings(entries, "MiniMax 额度").map((item) => item.anchor), ["package:minimax"]);
  assert.equal(searchSettings(entries, "JSON 路径")[0].rowAnchor, "accounts");
  assert.equal(searchSettings(entries, "额度").filter((item) => item.rowAnchor === "quota").length, 2);
  const permission = { ...entry("permission", "权限", "row", "agents", "MiniMax Code"), anchor: "package:minimax", rowAnchor: "permissions", keywords: ["额度"] };
  assert.equal(searchSettings([permission, ...entries], "额度")[0].rowAnchor, "quota", "a quota switch outranks an exact permission tag alias");
});
