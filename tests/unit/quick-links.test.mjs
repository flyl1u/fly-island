import assert from "node:assert/strict";
import test from "node:test";
import { getQuickLinksIslandHeight, quickLinksGridRows } from "../../src/features/quick-links/islandHeight.ts";
import {
  DEFAULT_QUICK_LINKS,
  DEFAULT_QUICK_LINK_TABS,
  makeQuickLink,
  normalizeQuickLinkColor,
  normalizeQuickLinkIcon,
  normalizeQuickLinkTabName,
  normalizeQuickLinkTabs,
  normalizeQuickLinkUrl,
  normalizeQuickLinks,
  quickLinkLetterFontSize,
  quickLinkLetterLayout,
  quickLinkLetterShowsFullName,
  quickLinkTabDisplayName,
  quickLinkTabIdFor,
  quickLinksInTab,
  reconcileQuickLinks,
  reorderQuickLinksInTab,
  QUICK_LINK_PALETTE,
  QUICK_LINK_TABS_MAX,
  QUICK_LINK_TAB_COLORS,
  transferQuickLinkToTab,
  normalizeQuickLinkUploadOffset,
  normalizeQuickLinkUploadZoom,
} from "../../src/features/quick-links/quickLinks.ts";
import { buildSearchUrl, normalizeSearchEngine } from "../../src/features/quick-links/searchEngines.ts";

test("网址只放行 http 与 https，裸域名补 https", () => {
  assert.equal(normalizeQuickLinkUrl("github.com"), "https://github.com/");
  assert.equal(normalizeQuickLinkUrl(" http://localhost:8080/a "), "http://localhost:8080/a");
  assert.equal(normalizeQuickLinkUrl("javascript:alert(1)"), "");
  assert.equal(normalizeQuickLinkUrl("file:///C:/Windows"), "");
  assert.equal(normalizeQuickLinkUrl("not a url"), "");
  assert.equal(normalizeQuickLinkUrl(42), "");
  // A bare host with a port is not a custom scheme.
  assert.equal(normalizeQuickLinkUrl("localhost:3000"), "https://localhost:3000/");
  assert.equal(normalizeQuickLinkUrl("example.com:8080/path"), "https://example.com:8080/path");
  assert.equal(normalizeQuickLinkUrl("LOCALHOST:3000?tab=1"), "https://localhost:3000/?tab=1");
  assert.equal(normalizeQuickLinkUrl("docs.example.com:443#part"), "https://docs.example.com/#part");
  assert.equal(normalizeQuickLinkUrl("[::1]:8443"), "https://[::1]:8443/");
  assert.equal(normalizeQuickLinkUrl("http:127.0.0.1"), "http://127.0.0.1/");
  for (const input of [
    "javascript:1", "file:42", "data:10", "custom:123/path", "mailto:123@example.org",
    "localhost:3000@other.invalid", "example.com:8080@other.invalid/path", "example.com:65536",
  ]) assert.equal(normalizeQuickLinkUrl(input), "", input);
});

test("首次读取给默认网址，空数组仍是用户清空的结果", () => {
  assert.deepEqual(normalizeQuickLinks(undefined), DEFAULT_QUICK_LINKS);
  assert.deepEqual(normalizeQuickLinks(null), DEFAULT_QUICK_LINKS);
  assert.deepEqual(normalizeQuickLinks([]), []);
});

test("坏数据被过滤，重复 id 和网址只留一条，名称缺省取域名", () => {
  const links = normalizeQuickLinks([
    { id: "a", name: "A", url: "example.com" },
    { id: "a", name: "Repeated id", url: "https://other.example/" },
    { id: "b", name: "", url: "example.com" },
    { id: "c", name: "Bad", url: "javascript:alert(1)" },
    null,
    "nope",
    { id: "d", name: "D", url: "https://www.bing.com/" },
  ]);
  assert.deepEqual(links.map((link) => [link.id, link.name, link.url]), [
    ["a", "A", "https://example.com/"],
    ["d", "D", "https://www.bing.com/"],
  ]);
});

test("新增网址时名称可留空，无效网址不会生成链接", () => {
  const link = makeQuickLink("", "www.example.org/path");
  assert.equal(link?.name, "www.example.org");
  assert.equal(link?.url, "https://www.example.org/path");
  assert.ok(link?.id);
  assert.deepEqual(link?.icon, { source: "letter" });
  assert.equal(makeQuickLink("A", "ftp://example.com"), null);
});

test("图标、描述与颜色被保留，坏值回退到安全默认", () => {
  const [link] = normalizeQuickLinks([{
    id: "x", name: "X", url: "example.org", description: "  一条描述  ",
    icon: { source: "upload", value: "data:image/png;base64,AAAA" }, color: "#FF5A54",
  }]);
  assert.equal(link.description, "一条描述");
  assert.deepEqual(link.icon, { source: "upload", value: "data:image/png;base64,AAAA" });
  assert.equal(link.color, "#ff5a54");
  assert.deepEqual(normalizeQuickLinkIcon({ source: "glyph", value: "star" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "site", value: "https://example.com/a.png" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: "https://evil.test/a.png" }), { source: "letter" });
  assert.equal(normalizeQuickLinkColor("javascript:red"), "");
  assert.equal(normalizeQuickLinkColor("#123456"), "#123456");
  assert.equal(normalizeQuickLinkColor("transparent"), "transparent");
  assert.ok(QUICK_LINK_PALETTE.includes("#5fa8e8"));
});

test("旧版官方与内置图标读取为文字图标，透明背景单独存为 transparent", () => {
  const resolved = "https://www.baidu.com/apple-touch-icon.png";
  assert.deepEqual(normalizeQuickLinkIcon({ source: "site", value: resolved }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "site", value: "javascript:alert(1)" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "glyph", value: "star" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "letter", value: resolved }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: "javascript:alert(1)" }), { source: "letter" });
  const [link] = normalizeQuickLinks([{ id: "t", name: "T", url: "example.org", color: "transparent" }]);
  assert.equal(link.color, "transparent");
});

test("文字图标可选首字或全称，缺省仍是首字", () => {
  assert.deepEqual(normalizeQuickLinkIcon({ source: "letter", value: "full" }), { source: "letter", value: "full" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "letter", value: "initial" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "letter" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "letter", value: "FULL" }), { source: "letter" });
  assert.equal(quickLinkLetterShowsFullName({ icon: { source: "letter", value: "full" } }), true);
  assert.equal(quickLinkLetterShowsFullName({ icon: { source: "letter" } }), false);
  assert.equal(quickLinkLetterShowsFullName({ icon: { source: "upload", value: "full" } }), false);
});

test("全称字号随文字变长收缩，且始终落在圆形图块内", () => {
  const size = 48;
  const one = quickLinkLetterFontSize(size, "百");
  const two = quickLinkLetterFontSize(size, "百度");
  const four = quickLinkLetterFontSize(size, "腾讯文档");
  const long = quickLinkLetterFontSize(size, "这是一个非常长的网站名称用来测试换行");
  assert.ok(Math.abs(one - size * 0.46) < 0.2);
  assert.ok(two < one && four < two && long < four, `${one}/${two}/${four}/${long}`);
  // 两个字应能排成一行：2 × 字号不超过内切方框宽度
  assert.ok(two * 2 <= size * 0.74 + 0.1);
  for (const value of [one, two, four, long]) {
    assert.ok(value >= size * 0.12 && value <= size * 0.46);
  }
  // 小尺寸（设置行 20px）也不会溢出
  assert.ok(quickLinkLetterFontSize(20, "腾讯文档") <= 20 * 0.46);
});

test("全称按视觉宽度拆行，不会把最后一个字孤立成一行", () => {
  assert.deepEqual(quickLinkLetterLayout(48, "GitHub").lines, ["Git", "Hub"]);
  assert.deepEqual(quickLinkLetterLayout(48, "百度").lines, ["百度"]);
  assert.deepEqual(quickLinkLetterLayout(48, "腾讯文档").lines, ["腾讯", "文档"]);
  assert.deepEqual(quickLinkLetterLayout(48, "哔哩哔哩").lines, ["哔哩", "哔哩"]);
  assert.deepEqual(quickLinkLetterLayout(48, "  ").lines, ["?"]);
  const long = quickLinkLetterLayout(48, "这是一个很长的网站名称").lines;
  assert.equal(long.length, 3);
  assert.equal(long.join(""), "这是一个很长的网站名称");
  for (const line of long) assert.ok(line.length >= 3, line);
  // 小尺寸下仍然给出可读的行数与字号
  assert.ok(quickLinkLetterLayout(20, "腾讯文档").fontSize >= 20 * 0.13);
});

test("搜索引擎只接受三者，查询串按各自参数编码", () => {
  assert.equal(normalizeSearchEngine("baidu"), "baidu");
  assert.equal(normalizeSearchEngine("yahoo"), "bing");
  assert.equal(buildSearchUrl("bing", "a b"), "https://www.bing.com/search?q=a%20b");
  assert.equal(buildSearchUrl("baidu", "中文"), "https://www.baidu.com/s?wd=%E4%B8%AD%E6%96%87");
  assert.equal(buildSearchUrl("google", "  "), "https://www.google.com/search");
});

test("岛上页面以五列网格排布（含末尾添加图标），编辑态需要更高的面板", () => {
  // One more tile (the dashed add button) shares the grid, so four links still fill one row.
  assert.equal(quickLinksGridRows(0), 1);
  assert.equal(quickLinksGridRows(3), 1);
  assert.equal(quickLinksGridRows(4), 1);
  assert.equal(quickLinksGridRows(5), 2);
  assert.equal(quickLinksGridRows(6), 2);
  assert.equal(quickLinksGridRows(10), 3);
  assert.equal(quickLinksGridRows(30), 7);
  const base = 86 + 26 + 34 + 10;
  const frame = 20; // the icon group's framed plate: 10px padding above and below
  const tabs = 24 + 10;
  const hint = 14 + 10;
  const oneRow = base + frame + 66 + tabs + hint;
  // Empty and one-row tabs are the same height; rows are 14px apart and stop growing after three.
  assert.equal(getQuickLinksIslandHeight(0), oneRow);
  assert.equal(getQuickLinksIslandHeight(1), oneRow);
  assert.equal(getQuickLinksIslandHeight(4), oneRow);
  assert.equal(getQuickLinksIslandHeight(5), base + frame + 66 * 2 + 14 + tabs + hint);
  assert.equal(getQuickLinksIslandHeight(6), base + frame + 66 * 2 + 14 + tabs + hint);
  assert.equal(getQuickLinksIslandHeight(10), base + frame + 66 * 3 + 14 * 2 + tabs + hint);
  assert.equal(getQuickLinksIslandHeight(15), base + frame + 66 * 3 + 14 * 2 + tabs + hint);
  assert.equal(getQuickLinksIslandHeight(16), getQuickLinksIslandHeight(15));
  assert.equal(getQuickLinksIslandHeight(30), getQuickLinksIslandHeight(15));
  assert.equal(getQuickLinksIslandHeight(3, true) - getQuickLinksIslandHeight(3), 26);
  assert.equal(getQuickLinksIslandHeight(3, false, true), 86 + 26 + 360);
  assert.equal(getQuickLinksIslandHeight(3, false, true, 320), 86 + 26 + 320);
});

test("标签页默认一个、最多六个，名称最多四字，坏数据与重复 id 被清理", () => {
  assert.deepEqual(normalizeQuickLinkTabs(undefined), DEFAULT_QUICK_LINK_TABS);
  assert.deepEqual(normalizeQuickLinkTabs(null), DEFAULT_QUICK_LINK_TABS);
  assert.deepEqual(normalizeQuickLinkTabs([]), DEFAULT_QUICK_LINK_TABS);
  assert.deepEqual(normalizeQuickLinkTabs("oops"), DEFAULT_QUICK_LINK_TABS);
  const tabs = normalizeQuickLinkTabs([
    { id: "a", name: "  购物  " }, { id: "a", name: "重复" }, null, { id: "b" },
    { id: "c", name: "视频" }, { id: "d", name: "学习" }, { id: "e", name: "工具" },
    { id: "f", name: "溢出" }, { id: "g", name: "超限" },
  ]);
  assert.equal(QUICK_LINK_TABS_MAX, 6);
  assert.equal(tabs.length, 6);
  assert.deepEqual(tabs.map((tab) => [tab.id, tab.name]), [
    ["a", "购物"], ["b", ""], ["c", "视频"], ["d", "学习"], ["e", "工具"], ["f", "溢出"],
  ]);
  assert.equal(normalizeQuickLinkTabName("123456789012345"), "1234");
  assert.equal(normalizeQuickLinkTabName("四个字名"), "四个字名");
  assert.equal(normalizeQuickLinkTabName("超过四个字"), "超过四个");
  assert.equal(normalizeQuickLinkTabName(12), "");
  assert.equal(quickLinkTabDisplayName({ name: "" }, 0, { defaultName: "常用", groupName: (n) => `分组 ${n}` }), "常用");
  assert.equal(quickLinkTabDisplayName({ name: "" }, 1, { defaultName: "常用", groupName: (n) => `分组 ${n}` }), "分组 2");
  assert.equal(quickLinkTabDisplayName({ name: "" }, 5, { defaultName: "常用", groupName: (n) => `分组 ${n}` }), "分组 6");
  assert.equal(quickLinkTabDisplayName({ name: "购物" }, 1, { defaultName: "常用", groupName: (n) => `分组 ${n}` }), "购物");
  assert.equal(new Set(QUICK_LINK_TAB_COLORS).size, 6);
});

test("网址记住所属标签页，旧数据与失效标签归到第一个标签页", () => {
  const tabs = [{ id: "first", name: "" }, { id: "second", name: "购物" }];
  assert.deepEqual(normalizeQuickLinkTabs([...tabs]), tabs);
  const [saved] = normalizeQuickLinks([{ id: "x", name: "X", url: "example.org", tab: "second" }]);
  assert.equal(saved.tab, "second");
  const [cleared] = normalizeQuickLinks([{ id: "y", name: "Y", url: "example.org", tab: "  " }]);
  assert.equal(cleared.tab, undefined);
  const links = reconcileQuickLinks([
    { id: "old", name: "旧", url: "https://old.example/" },
    { id: "new", name: "新", url: "https://new.example/", tab: "second" },
    { id: "gone", name: "失效", url: "https://gone.example/", tab: "removed" },
  ], tabs);
  assert.deepEqual(links.map((link) => link.tab), ["first", "second", "first"]);
  assert.equal(quickLinkTabIdFor({ tab: "removed" }, tabs), "first");
  assert.deepEqual(quickLinksInTab(links, tabs, "second").map((link) => link.id), ["new"]);
  assert.deepEqual(quickLinksInTab(links, tabs, "missing").map((link) => link.id), ["old", "gone"]);
});

test("同一标签页内拖动排序不影响其他标签页在存储中的位置", () => {
  const tabs = [{ id: "first", name: "" }, { id: "second", name: "" }];
  const links = [
    { id: "a", name: "A", url: "https://a.example/", tab: "first" },
    { id: "x", name: "X", url: "https://x.example/", tab: "second" },
    { id: "b", name: "B", url: "https://b.example/", tab: "first" },
    { id: "y", name: "Y", url: "https://y.example/", tab: "second" },
    { id: "c", name: "C", url: "https://c.example/", tab: "first" },
  ];
  const moved = reorderQuickLinksInTab(links, tabs, "a", 2);
  assert.deepEqual(moved.map((link) => link.id), ["b", "x", "c", "y", "a"]);
  assert.deepEqual(quickLinksInTab(moved, tabs, "first").map((link) => link.id), ["b", "c", "a"]);
  assert.deepEqual(quickLinksInTab(moved, tabs, "second").map((link) => link.id), ["x", "y"]);
  assert.equal(reorderQuickLinksInTab(links, tabs, "a", 0), links);
  assert.equal(reorderQuickLinksInTab(links, tabs, "missing", 1), links);
});

test("拖到分组标签可把网址移到该标签页末尾，其他标签页相对顺序不变", () => {
  const tabs = [{ id: "first", name: "" }, { id: "second", name: "购物" }];
  const links = [
    { id: "a", name: "A", url: "https://a.example/", tab: "first" },
    { id: "x", name: "X", url: "https://x.example/", tab: "second" },
    { id: "b", name: "B", url: "https://b.example/", tab: "first" },
  ];
  const moved = transferQuickLinkToTab(links, tabs, "a", "second");
  assert.deepEqual(moved.map((link) => link.id), ["x", "b", "a"]);
  assert.deepEqual(quickLinksInTab(moved, tabs, "first").map((link) => link.id), ["b"]);
  assert.deepEqual(quickLinksInTab(moved, tabs, "second").map((link) => link.id), ["x", "a"]);
  assert.equal(transferQuickLinkToTab(links, tabs, "a", "second")[2].tab, "second");
  assert.equal(transferQuickLinkToTab(links, tabs, "a", "first"), links);
  assert.equal(transferQuickLinkToTab(links, tabs, "a", "missing"), links);
  assert.equal(transferQuickLinkToTab(links, tabs, "missing", "second"), links);
});

test("岛屿排序锁默认关闭，保存后可读回，异常存储回退为上锁", async () => {
  const values = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
  try {
    const { loadQuickLinksOrderUnlocked, saveQuickLinksOrderUnlocked, QUICK_LINKS_ORDER_UNLOCKED_KEY } =
      await import("../../src/features/quick-links/storage.ts");
    assert.equal(loadQuickLinksOrderUnlocked(), false);
    assert.equal(saveQuickLinksOrderUnlocked(true), true);
    assert.equal(values.get(QUICK_LINKS_ORDER_UNLOCKED_KEY), "true");
    assert.equal(loadQuickLinksOrderUnlocked(), true);
    assert.equal(saveQuickLinksOrderUnlocked(false), true);
    assert.equal(values.get(QUICK_LINKS_ORDER_UNLOCKED_KEY), "false");
    assert.equal(loadQuickLinksOrderUnlocked(), false);
    values.set(QUICK_LINKS_ORDER_UNLOCKED_KEY, "yes");
    assert.equal(loadQuickLinksOrderUnlocked(), false);
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("Storage blocked"); } });
    assert.equal(loadQuickLinksOrderUnlocked(), false);
    assert.equal(saveQuickLinksOrderUnlocked(true), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});

test("标签页与当前标签页的存储键默认值、读写和异常回退", async () => {
  const values = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
  try {
    const {
      loadQuickLinkTabs, saveQuickLinkTabs, QUICK_LINKS_TABS_KEY,
      loadQuickLinksActiveTab, saveQuickLinksActiveTab, QUICK_LINKS_ACTIVE_TAB_KEY,
    } = await import("../../src/features/quick-links/storage.ts");
    assert.deepEqual(loadQuickLinkTabs(), [{ id: "default", name: "" }]);
    assert.equal(loadQuickLinksActiveTab(), "");
    const tabs = [{ id: "t1", name: "购物" }, { id: "t2", name: "" }];
    assert.equal(saveQuickLinkTabs(tabs), true);
    assert.deepEqual(JSON.parse(values.get(QUICK_LINKS_TABS_KEY)), tabs);
    assert.deepEqual(loadQuickLinkTabs(), tabs);
    assert.equal(saveQuickLinksActiveTab("t2"), true);
    assert.equal(values.get(QUICK_LINKS_ACTIVE_TAB_KEY), "t2");
    assert.equal(loadQuickLinksActiveTab(), "t2");
    values.set(QUICK_LINKS_TABS_KEY, "{broken");
    assert.deepEqual(loadQuickLinkTabs(), [{ id: "default", name: "" }]);
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("Storage blocked"); } });
    assert.deepEqual(loadQuickLinkTabs(), [{ id: "default", name: "" }]);
    assert.equal(saveQuickLinkTabs(tabs), false);
    assert.equal(loadQuickLinksActiveTab(), "");
    assert.equal(saveQuickLinksActiveTab("t1"), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});

test("隐藏图标名称的开关默认显示名称，读写后切换并可从异常存储回退", async () => {
  const values = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
  try {
    const {
      loadQuickLinksNamesHidden, saveQuickLinksNamesHidden, QUICK_LINKS_NAMES_HIDDEN_KEY,
    } = await import("../../src/features/quick-links/storage.ts");
    assert.equal(loadQuickLinksNamesHidden(), false);
    assert.equal(saveQuickLinksNamesHidden(true), true);
    assert.equal(values.get(QUICK_LINKS_NAMES_HIDDEN_KEY), "true");
    assert.equal(loadQuickLinksNamesHidden(), true);
    assert.equal(saveQuickLinksNamesHidden(false), true);
    assert.equal(values.get(QUICK_LINKS_NAMES_HIDDEN_KEY), "false");
    assert.equal(loadQuickLinksNamesHidden(), false);
    values.set(QUICK_LINKS_NAMES_HIDDEN_KEY, "yes");
    assert.equal(loadQuickLinksNamesHidden(), false);
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("Storage blocked"); } });
    assert.equal(loadQuickLinksNamesHidden(), false);
    assert.equal(saveQuickLinksNamesHidden(true), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});


test("上传图标可保存缩放与裁剪偏移，越界值钳制、默认值省略", () => {
  const image = "data:image/png;base64,AAAA";
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: image }), { source: "upload", value: image });
  assert.deepEqual(
    normalizeQuickLinkIcon({ source: "upload", value: image, zoom: 2.25, offsetX: 0.25, offsetY: -0.5 }),
    { source: "upload", value: image, zoom: 2.25, offsetX: 0.25, offsetY: -0.5 },
  );
  assert.deepEqual(
    normalizeQuickLinkIcon({ source: "upload", value: image, zoom: 9, offsetX: 4, offsetY: -8 }),
    { source: "upload", value: image, zoom: 3, offsetX: 1, offsetY: -1 },
  );
  assert.deepEqual(
    normalizeQuickLinkIcon({ source: "upload", value: image, zoom: 0.4, offsetX: "0.5", offsetY: Number.NaN }),
    { source: "upload", value: image },
  );
  assert.equal(normalizeQuickLinkUploadZoom(2.346), 2.35);
  assert.equal(normalizeQuickLinkUploadZoom(0.2), 1);
  assert.equal(normalizeQuickLinkUploadZoom("bad"), 1);
  assert.equal(normalizeQuickLinkUploadOffset(0.1234), 0.123);
  assert.equal(normalizeQuickLinkUploadOffset(-0.0004), 0);
  assert.equal(normalizeQuickLinkUploadOffset("0.5"), 0);
  assert.equal(normalizeQuickLinkUploadOffset(Number.POSITIVE_INFINITY), 0);
});

