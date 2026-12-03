import assert from "node:assert/strict";
import test from "node:test";
import {
  detectPrimaryLanguage,
  layoutTranslatedText,
  resolveInlineTranslationDirection,
  sampleLineColors,
} from "../../src/features/screenshot/inlineTranslation.ts";

test("detectPrimaryLanguage and resolveInlineTranslationDirection follow Fly Island settings and flip when source matches target", () => {
  assert.equal(detectPrimaryLanguage("微信电脑端截图"), "zh");
  assert.equal(detectPrimaryLanguage("Hello world from Fly Island"), "en");
  assert.equal(detectPrimaryLanguage("こんにちは世界"), "ja");
  assert.equal(detectPrimaryLanguage("안녕하세요 세상"), "ko");

  // Default "auto" -> Chinese target for English, flips to English for Chinese
  assert.equal(resolveInlineTranslationDirection("auto", "Hello world"), "auto/zh-CN");
  assert.equal(resolveInlineTranslationDirection("auto", "你好世界"), "auto/en");
  assert.equal(resolveInlineTranslationDirection("auto/auto", "Hello world"), "auto/zh-CN");
  assert.equal(resolveInlineTranslationDirection("auto/auto", "你好世界"), "auto/en");
  // Configured Chinese target -> flips to English if source is Chinese
  assert.equal(resolveInlineTranslationDirection("en-zh", "Hello world"), "en-zh");
  assert.equal(resolveInlineTranslationDirection("en-zh", "微信电脑端截图"), "auto/en");
  assert.equal(resolveInlineTranslationDirection("auto/zh-CN", "微信电脑端截图"), "auto/en");
  // Configured English target -> flips to Chinese if source is English
  assert.equal(resolveInlineTranslationDirection("zh-en", "你好世界"), "zh-en");
  assert.equal(resolveInlineTranslationDirection("zh-en", "Hello world"), "auto/zh-CN");
  // Configured Japanese/Korean target -> flips to Chinese if source is already that language
  assert.equal(resolveInlineTranslationDirection("auto/ja", "こんにちは世界"), "auto/zh-CN");
  assert.equal(resolveInlineTranslationDirection("auto/ja", "Hello world"), "auto/ja");
  assert.equal(resolveInlineTranslationDirection("auto/ko", "안녕하세요"), "auto/zh-CN");
});

test("sampleLineColors picks outside ring background and highest-contrast interior foreground", () => {
  const width = 40, height = 24;
  const pixels = new Uint8ClampedArray(width * height * 4);
  // Fill light beige background (245, 240, 230)
  for (let i = 0; i < width * height; i++) {
    pixels[i * 4] = 245;
    pixels[i * 4 + 1] = 240;
    pixels[i * 4 + 2] = 230;
    pixels[i * 4 + 3] = 255;
  }
  // Draw dark blue strokes (20, 60, 180) inside box (6, 4, 28, 16)
  for (let y = 8; y < 16; y++) {
    for (let x = 10; x < 30; x += 2) {
      const idx = (y * width + x) * 4;
      pixels[idx] = 20;
      pixels[idx + 1] = 60;
      pixels[idx + 2] = 180;
    }
  }
  const sampled = sampleLineColors(pixels, width, height, { x: 6, y: 4, width: 28, height: 16 });
  assert.deepEqual(sampled.bgRgb, [245, 240, 230]);
  assert.deepEqual(sampled.fgRgb, [20, 60, 180]);
});

test("layoutTranslatedText shrinks single line first and wraps within box height when text is long", () => {
  const measure = (sample, fontSize) => sample.length * fontSize * 0.6;
  const shortFit = layoutTranslatedText("Hello", 200, 24, measure);
  assert.equal(shortFit.lines.length, 1);
  assert.ok(shortFit.fontSize >= 18 && shortFit.fontSize <= 24);

  const shrunkFit = layoutTranslatedText("Hello translated", 120, 24, measure);
  assert.equal(shrunkFit.lines.length, 1);
  assert.ok(shrunkFit.fontSize < shortFit.fontSize);

  const wrappedFit = layoutTranslatedText("A much longer translated sentence that needs wrapping inside a tall box", 110, 48, measure);
  assert.ok(wrappedFit.lines.length >= 2);
  assert.ok(wrappedFit.lines.length * wrappedFit.lineHeight <= 50);
});
