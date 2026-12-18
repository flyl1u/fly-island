import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeQuickLinkIcon,
  quickLinkDirectUrl,
  quickLinkSaveIssue,
  isQuickLinkUploadMime,
  QUICK_LINK_ICON_VALUE_MAX,
  QUICK_LINK_UPLOAD_BYTES_MAX,
  QUICK_LINK_UPLOAD_DIMENSION_MAX,
  QUICK_LINK_UPLOAD_MIME_TYPES,
} from "../../src/features/quick-links/quickLinks.ts";

test("搜索框中的完整 http(s) 网址直接打开，重复网址与上限写前拒绝", () => {
  assert.equal(quickLinkDirectUrl(" https://example.com/path?private=demo "), "https://example.com/path?private=demo");
  assert.equal(quickLinkDirectUrl("http://intranet.local:8080/"), "http://intranet.local:8080/");
  assert.equal(quickLinkDirectUrl("example.com"), "");
  assert.equal(quickLinkDirectUrl("hello world"), "");
  assert.equal(quickLinkDirectUrl("javascript:alert(1)"), "");
  const list = [{ id: "a", url: "https://a.example/", name: "A" }];
  assert.equal(quickLinkSaveIssue(list, { id: "b", url: "https://a.example" }, true), "duplicate-url");
  assert.equal(quickLinkSaveIssue(list, { id: "a", url: "https://a.example/" }, false), null);
  assert.equal(quickLinkSaveIssue(list, { id: "b", url: "not a url" }, true), "invalid-url");
  const full = Array.from({ length: 30 }, (_, index) => ({ id: `i${index}`, url: `https://${index}.example/`, name: "x" }));
  assert.equal(quickLinkSaveIssue(full, { id: "new", url: "https://new.example/" }, true), "full");
  assert.equal(quickLinkSaveIssue(full.slice(0, 29), { id: "new", url: "https://new.example/" }, true), null);
});

test("上传图标拒绝超长与非 base64 载荷，上传入口只接受四种位图", () => {
  assert.equal(QUICK_LINK_ICON_VALUE_MAX, 400000);
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: "data:image/png;base64,?!?" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: `data:image/png;base64,${"A".repeat(QUICK_LINK_ICON_VALUE_MAX)}` }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: "data:image/png;base64,AAA" }), { source: "letter" });
  assert.deepEqual(normalizeQuickLinkIcon({ source: "upload", value: "data:image/png;base64,AAAA" }), { source: "upload", value: "data:image/png;base64,AAAA" });
  assert.equal(QUICK_LINK_UPLOAD_MIME_TYPES.join(","), "image/png,image/jpeg,image/webp,image/gif");
  assert.equal(isQuickLinkUploadMime("image/png"), true);
  assert.equal(isQuickLinkUploadMime("image/gif"), true);
  assert.equal(isQuickLinkUploadMime("image/svg+xml"), false);
  assert.equal(QUICK_LINK_UPLOAD_BYTES_MAX, 8 * 1024 * 1024);
  assert.equal(QUICK_LINK_UPLOAD_DIMENSION_MAX, 8192);
});
