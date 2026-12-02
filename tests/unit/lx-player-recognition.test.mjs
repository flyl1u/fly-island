import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

// Load the pure predicate without mounting the hook or importing desktop IPC.
const source = readFileSync(new URL("../../src/features/media/lyrics/useLyrics.ts", import.meta.url), "utf8");
const predicate = source.match(/export function isLxMusicPlayer[\s\S]*?\n\}/)?.[0];
assert.ok(predicate);
const exports = {};
runInNewContext(ts.transpileModule(predicate, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports });

test("LX original, LX-N and legacy process names all select local lyrics", () => {
  for (const id of ["cn.toside.music.desktop", "cn.toside.music.desktop.netease", "CN.TOSIDE.MUSIC.DESKTOP",
    "CN.TOSIDE.MUSIC.DESKTOP.NETEASE", "lx-music-desktop.exe", "LXMusic", "lx_music"]) {
    assert.equal(exports.isLxMusicPlayer(id), true, id);
  }
  for (const id of ["cloudmusic.exe", "QQMusic.exe", "MSEdge", "", null, undefined]) {
    assert.equal(exports.isLxMusicPlayer(id), false, String(id));
  }
});

const compatibilitySource = readFileSync(new URL("../../src/features/media/MediaCompatibilitySection.tsx", import.meta.url), "utf8");
const neteasePredicate = compatibilitySource.match(/const isNetease = [^\n]+;/)?.[0];
assert.ok(neteasePredicate);
const isNetease = runInNewContext(ts.transpileModule(neteasePredicate, {}).outputText + "\nisNetease;", {
  isLxMusicPlayer: exports.isLxMusicPlayer,
});

test("compatibility plugin controls belong to NetEase, never LX or LX-N", () => {
  for (const id of ["cn.toside.music.desktop", "CN.TOSIDE.MUSIC.DESKTOP.NETEASE", "lx-music-desktop.exe", "lxmusic", "lx_music"]) {
    assert.equal(isNetease(id), false, id);
  }
  for (const id of ["cloudmusic.exe", "NETEASE.CLOUDMUSIC"]) assert.equal(isNetease(id), true, id);
});
