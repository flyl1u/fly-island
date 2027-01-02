import type { TranslationProvider } from "../translation/providers";

export type ImageTextLine = { text: string; x: number; y: number; width: number; height: number };
type TranslationResult = { translated: string; error: string | null };
export type TranslatedImageLine = ImageTextLine & TranslationResult;
type Piece = { text: string; line: number; part: number; separator: string };
type Translate = {
  batch: (texts: string[]) => Promise<string[] | null>;
  single: (text: string) => Promise<string>;
};

const MARKER_BUDGET = 24;
const MAX_ITEMS = 32;
const MAX_CONCURRENT = 4;
let activeRequests = 0;
const waiting: Array<() => void> = [];

function utf8Size(character: string) {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

function splitText(text: string, limit: number, sizeOf: (character: string) => number) {
  const pieces: Array<{ text: string; separator: string; size: number }> = [];
  let rest = text.trim();
  while (rest) {
    let end = 0;
    let size = 0;
    let naturalEnd = 0;
    let naturalSize = 0;
    for (const character of rest) {
      const sizeNext = size + sizeOf(character);
      if (sizeNext > limit) break;
      size = sizeNext;
      end += character.length;
      if (size >= limit / 2 && /[\s.!?。！？；;]/u.test(character)) {
        naturalEnd = end;
        naturalSize = size;
      }
    }
    if (end < rest.length && naturalEnd) {
      end = naturalEnd;
      size = naturalSize;
    }
    const raw = rest.slice(0, end);
    const input = raw.trimEnd();
    const following = rest.slice(end);
    rest = following.trimStart();
    const separator = raw.slice(input.length) + following.slice(0, following.length - rest.length);
    pieces.push({ text: input, separator, size });
  }
  return pieces;
}

export function createTranslationBatches(lines: readonly string[], provider: TranslationProvider) {
  const limit = provider === "mymemory" ? 480 : provider === "google" || provider === "microsoft" ? 4_000 : 2_400;
  const sizeOf = provider === "mymemory" ? utf8Size : (character: string) => character.length;
  const batches: Piece[][] = [];
  let current: Piece[] = [];
  let used = 0;
  for (const [line, text] of lines.entries()) {
    for (const [part, piece] of splitText(text, limit - MARKER_BUDGET, sizeOf).entries()) {
      const size = piece.size + MARKER_BUDGET;
      if (current.length === MAX_ITEMS || used + size > limit) {
        batches.push(current);
        current = [];
        used = 0;
      }
      current.push({ text: piece.text, separator: piece.separator, line, part });
      used += size;
    }
  }
  if (current.length) batches.push(current);
  return batches;
}

async function request<Result>(run: () => Promise<Result>, cancelled: () => boolean): Promise<Result | null> {
  if (cancelled()) return null;
  if (activeRequests < MAX_CONCURRENT) activeRequests++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return cancelled() ? null : await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeRequests--;
  }
}

function failed(error: string): TranslationResult {
  return { translated: "", error };
}

async function translateBatch(batch: Piece[], translate: Translate, cancelled: () => boolean): Promise<TranslationResult[]> {
  const texts = batch.map((piece) => piece.text);
  if (texts.length > 1) {
    try {
      const reply = await request(() => translate.batch(texts), cancelled);
      if (cancelled()) return [];
      if (Array.isArray(reply) && reply.length === texts.length && reply.every((text) => typeof text === "string" && text.trim())) {
        return reply.map((text) => ({ translated: text.trim(), error: null }));
      }
    } catch (cause) {
      return texts.map(() => failed(String(cause)));
    }
  }
  return Promise.all(texts.map(async (text) => {
    try {
      const translated = (await request(() => translate.single(text), cancelled))?.trim() ?? "";
      return { translated, error: translated ? null : "" };
    } catch (cause) {
      return failed(String(cause));
    }
  }));
}

export async function translateImageLines<Line extends { text: string }>(
  lines: readonly Line[],
  provider: TranslationProvider,
  translate: Translate,
  onBatch: (results: Array<{ index: number; result: Line & TranslationResult }>) => void,
  cancelled: () => boolean = () => false,
): Promise<void> {
  const batches = createTranslationBatches(lines.map((line) => line.text), provider);
  const pending = lines.map(() => ({ remaining: 0, parts: [] as string[], error: null as string | null }));
  for (const batch of batches) for (const piece of batch) pending[piece.line].remaining++;

  await Promise.all(batches.map(async (batch) => {
    const replies = await translateBatch(batch, translate, cancelled);
    if (cancelled()) return;
    const completed = batch.flatMap((piece, at) => {
      const { translated, error } = replies[at];
      const row = pending[piece.line];
      row.parts[piece.part] = translated + piece.separator;
      if (error !== null && (!row.error || error)) row.error = error;
      if (--row.remaining > 0) return [];
      const result = row.error === null ? { error: null, translated: row.parts.join("") } : failed(row.error);
      return [{ index: piece.line, result: { ...lines[piece.line], ...result } }];
    });
    if (completed.length) onBatch(completed);
  }));
}
