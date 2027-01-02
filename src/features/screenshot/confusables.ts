// Confusable characters for OCR proofreading: right-click a character to replace it with a look-alike.
const GROUPS = ["Il1|", "Oo0", "Ss5", "Zz2", "Bb8", "Gg69", "Cc("];
const PUNCT: Record<string, string> = {
  ",": "，", "，": ",", ".": "。", "。": ".", "!": "！", "！": "!", "?": "？", "？": "?",
  ":": "：", "：": ":", ";": "；", "；": ";", "(": "（", "（": "(", ")": "）", "）": ")",
  "[": "【", "【": "[", "]": "】", "】": "]", "\"": "“”", "“": "\"", "”": "\"",
  "'": "‘’", "‘": "'", "’": "'",
};

export function confusablesFor(ch: string): string[] {
  if (!ch || ch.length !== 1) return [];
  const options = new Set<string>();
  for (const group of GROUPS) {
    if (group.includes(ch)) for (const item of group) if (item !== ch) options.add(item);
  }
  const punct = PUNCT[ch];
  if (punct) for (const item of punct) if (item !== ch) options.add(item);
  return [...options];
}

export function hasConfusables(ch: string): boolean {
  return confusablesFor(ch).length > 0;
}
