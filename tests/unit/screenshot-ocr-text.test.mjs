import assert from "node:assert/strict";
import test from "node:test";
import { joinOcrFragments, normalizeOcrLine, normalizeOcrText } from "../../src/features/screenshot/ocrText.ts";
import { naturalTextLines } from "../../src/features/screenshot/ocrDocument.ts";

test("OCR spacing strips spaces around CJK, Kana, Hangul and fullwidth punctuation while preserving English word spaces", () => {
  assert.equal(normalizeOcrLine("微 信 电 脑 端"), "微信电脑端");
  assert.equal(normalizeOcrLine("Hello world"), "Hello world");
  assert.equal(normalizeOcrLine("Hello   world"), "Hello world");
  assert.equal(normalizeOcrLine("使用 Windows 系统"), "使用Windows系统");
  assert.equal(normalizeOcrLine("第 1 章 2026 年"), "第1章2026年");
  assert.equal(joinOcrFragments(["电脑端", "截图"]), "电脑端截图");
  assert.equal(joinOcrFragments(["Hello", "world"]), "Hello world");
  assert.equal(joinOcrFragments(["使用", "Windows", "系统"]), "使用Windows系统");
  // CJK Extension A/B & Compatibility Ideographs
  assert.equal(normalizeOcrLine("㐀 㐁 𠀀 𠀁 豈 更"), "㐀㐁𠀀𠀁豈更");
  // Japanese Kana, Korean Hangul, fullwidth punctuation and ideographic spaces
  assert.equal(normalizeOcrLine("こ ん に ち は 世 界"), "こんにちは世界");
  assert.equal(normalizeOcrLine("テ ス ト 123"), "テスト123");
  assert.equal(normalizeOcrLine("한 글 테 스 트"), "한글테스트");
  assert.equal(normalizeOcrLine("你好 ， 世界 ！ （ 测 试 ）"), "你好，世界！（测试）");
  assert.equal(normalizeOcrLine("Hello ， 世界"), "Hello，世界");
  assert.equal(normalizeOcrLine("微\u3000信 Hello\u3000world"), "微信Hello world");
  assert.equal(normalizeOcrText("微 信\r\nHello  world"), "微信\nHello world");
});

test("naturalTextLines joins same-row CJK fragments without spaces and English fragments with one space", () => {
  const merged = naturalTextLines([
    { text: "电脑端", x: 10, y: 10, width: 60, height: 20 },
    { text: "截图", x: 75, y: 11, width: 40, height: 20 },
    { text: "Hello", x: 10, y: 50, width: 50, height: 20 },
    { text: "world", x: 65, y: 50, width: 50, height: 20 },
    { text: "微 信", x: 10, y: 90, width: 40, height: 20 },
    { text: "Windows", x: 55, y: 90, width: 80, height: 20 },
    { text: "系 统", x: 140, y: 90, width: 40, height: 20 },
  ]);
  assert.deepEqual(merged.map((line) => line.text), [
    "电脑端截图",
    "Hello world",
    "微信Windows系统",
  ]);
});
