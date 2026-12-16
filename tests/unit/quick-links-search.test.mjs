import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchUrl, CUSTOM_SEARCH_ENGINES_MAX, makeCustomSearchEngine, normalizeCustomSearchEngines,
  normalizeCustomSearchEngineTemplate, normalizeSearchEngine,
} from "../../src/features/quick-links/searchEngines.ts";

test("自定义搜索引擎：模板必须为含 %s 的 http(s)，支持 {query}，坏数据被清理", () => {
  assert.equal(normalizeCustomSearchEngineTemplate("https://example.com/search?q=%s"), "https://example.com/search?q=%s");
  assert.equal(normalizeCustomSearchEngineTemplate("https://example.com/s?q={query}&lang=zh"), "https://example.com/s?q=%s&lang=zh");
  assert.equal(normalizeCustomSearchEngineTemplate("https://example.com/search?q="), "");
  assert.equal(normalizeCustomSearchEngineTemplate("javascript:alert(%s)"), "");
  assert.equal(normalizeCustomSearchEngineTemplate("ftp://example.com/?q=%s"), "");
  assert.equal(normalizeCustomSearchEngineTemplate("not a url %s"), "");
  assert.equal(normalizeCustomSearchEngineTemplate(""), "");
  const made = makeCustomSearchEngine(" 知乎 ", "https://www.zhihu.com/search?type=content&q={query}");
  assert.equal(made.name, "知乎");
  assert.equal(made.template, "https://www.zhihu.com/search?type=content&q=%s");
  assert.ok(made.id);
  assert.equal(makeCustomSearchEngine("", "https://example.com/?q=%s"), null);
  assert.equal(makeCustomSearchEngine("坏", "https://example.com/?q=1"), null);

  const engines = normalizeCustomSearchEngines([
    { id: "one", name: "甲", template: "https://a.example/?q=%s" },
    { id: "one", name: "重复 id", template: "https://b.example/?q=%s" },
    { id: "bad", name: "坏", template: "https://c.example/" },
    null,
    { id: "two", name: "乙", template: "https://a.example/?q=%s" },
  ]);
  assert.deepEqual(engines.map((item) => [item.name, item.template]), [
    ["甲", "https://a.example/?q=%s"], ["重复 id", "https://b.example/?q=%s"],
  ]);
  assert.equal(new Set(engines.map((item) => item.id)).size, 2);
  const many = normalizeCustomSearchEngines(Array.from({ length: 12 }, (_, index) => ({
    id: `e${index}`, name: `引擎${index}`, template: `https://e${index}.example/?q=%s`,
  })));
  assert.equal(CUSTOM_SEARCH_ENGINES_MAX, 10);
  assert.equal(many.length, 10);
});

test("自定义搜索引擎可被选中并把搜索词填入模板，失效时回退必应", () => {
  const custom = { id: "zhihu", name: "知乎", template: "https://www.zhihu.com/search?q=%s&type=content" };
  assert.equal(normalizeSearchEngine("zhihu", [custom]), "zhihu");
  assert.equal(normalizeSearchEngine("missing", [custom]), "bing");
  assert.equal(buildSearchUrl("zhihu", "中文 a", [custom]), "https://www.zhihu.com/search?q=%E4%B8%AD%E6%96%87%20a&type=content");
  assert.equal(buildSearchUrl("zhihu", "a", []), "https://www.bing.com/search?q=a");
});

test("自定义搜索引擎与所选引擎的存储读写、删除后回退默认引擎", async () => {
  const values = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
  try {
    const {
      loadCustomSearchEngines, saveCustomSearchEngines, QUICK_LINKS_CUSTOM_ENGINES_KEY,
      loadQuickLinksSearchEngine, saveQuickLinksSearchEngine, QUICK_LINKS_SEARCH_ENGINE_KEY,
    } = await import("../../src/features/quick-links/storage.ts");
    assert.deepEqual(loadCustomSearchEngines(), []);
    assert.equal(loadQuickLinksSearchEngine(), "bing");
    const custom = [{ id: "zhihu", name: "知乎", template: "https://www.zhihu.com/search?q=%s" }];
    assert.equal(saveCustomSearchEngines(custom), true);
    assert.deepEqual(JSON.parse(values.get(QUICK_LINKS_CUSTOM_ENGINES_KEY)), custom);
    assert.deepEqual(loadCustomSearchEngines(), custom);
    assert.equal(saveQuickLinksSearchEngine("zhihu"), true);
    assert.equal(values.get(QUICK_LINKS_SEARCH_ENGINE_KEY), "zhihu");
    assert.equal(loadQuickLinksSearchEngine(), "zhihu");
    // Stored selection pointing at a missing custom engine falls back to the default.
    assert.equal(saveQuickLinksSearchEngine("gone"), true);
    assert.equal(loadQuickLinksSearchEngine(), "bing");
    values.set(QUICK_LINKS_CUSTOM_ENGINES_KEY, "{broken");
    assert.deepEqual(loadCustomSearchEngines(), []);
    saveQuickLinksSearchEngine("zhihu");
    assert.equal(loadQuickLinksSearchEngine(), "bing");
    assert.equal(saveCustomSearchEngines(custom), true);
    assert.equal(loadQuickLinksSearchEngine(), "zhihu");
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("Storage blocked"); } });
    assert.deepEqual(loadCustomSearchEngines(), []);
    assert.equal(saveCustomSearchEngines(custom), false);
    assert.equal(loadQuickLinksSearchEngine(), "bing");
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});
