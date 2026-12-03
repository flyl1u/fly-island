/** Single OCR spacing rule shared conceptually with Rust `screenshot/ocr.rs`. */

function isCjkNoSpace(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x11ff) || // Hangul Jamo
    (code >= 0x2e80 && code <= 0x2fdf) || // CJK Radicals Supplement & Kangxi Radicals
    (code >= 0x3001 && code <= 0x303f) || // CJK Symbols and Punctuation (excluding U+3000 space)
    (code >= 0x3040 && code <= 0x309f) || // Hiragana
    (code >= 0x30a0 && code <= 0x30ff) || // Katakana
    (code >= 0x3100 && code <= 0x312f) || // Bopomofo
    (code >= 0x3130 && code <= 0x318f) || // Hangul Compatibility Jamo
    (code >= 0x31a0 && code <= 0x31ff) || // Bopomofo Extended, CJK Strokes, Katakana Phonetic Ext
    (code >= 0x3400 && code <= 0x4dbf) || // CJK Unified Ideographs Extension A
    (code >= 0x4e00 && code <= 0x9fff) || // CJK Unified Ideographs
    (code >= 0xa960 && code <= 0xa97f) || // Hangul Jamo Extended-A
    (code >= 0xac00 && code <= 0xd7ff) || // Hangul Syllables & Jamo Extended-B
    (code >= 0xf900 && code <= 0xfaff) || // CJK Compatibility Ideographs
    (code >= 0xfe10 && code <= 0xfe1f) || // Vertical Forms
    (code >= 0xfe30 && code <= 0xfe6f) || // CJK Compatibility Forms & Small Form Variants
    (code >= 0xff01 && code <= 0xff9f) || // Fullwidth ASCII/punctuation & Halfwidth CJK/Katakana
    (code >= 0xffe0 && code <= 0xffee) || // Fullwidth symbol variants
    (code >= 0x20000 && code <= 0x323af) // CJK Extensions B-I & Compatibility Supplement
  );
}

/** Normalize spaces inside one OCR line: drop spaces adjacent to CJK/Kana/Hangul/fullwidth, collapse others to one space. */
export function normalizeOcrLine(text: string): string {
  let output = "";
  let prevCode: number | null = null;
  let pendingSpace = false;

  for (const ch of text) {
    if (/\s/.test(ch)) {
      if (prevCode !== null) pendingSpace = true;
      continue;
    }
    const code = ch.codePointAt(0)!;
    if (pendingSpace && prevCode !== null) {
      if (!isCjkNoSpace(prevCode) && !isCjkNoSpace(code)) output += " ";
      pendingSpace = false;
    }
    output += ch;
    prevCode = code;
  }
  return output;
}

/** Normalize multi-line OCR text while preserving line breaks. */
export function normalizeOcrText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(normalizeOcrLine)
    .join("\n")
    .trim();
}

/** Join fragments on the same visual line with the unified spacing rule. */
export function joinOcrFragments(fragments: readonly string[]): string {
  return normalizeOcrLine(fragments.join(" "));
}
