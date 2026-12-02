import assert from "node:assert/strict";
import test from "node:test";
import { translationBlocks } from "../../src/features/screenshot/scroll/translationBlocks.ts";
test("long-image translation batches natural lines, bounds requests and preserves their order",()=>{
  const lines=Array.from({length:200},(_,i)=>`Line ${i}: 一段中文与 English 文字。`);
  const blocks=translationBlocks(lines);
  assert.ok(blocks.length<10);
  assert.ok(blocks.every(block=>block.length<=1200));
  assert.equal(blocks.join("\n"),lines.join("\n"));
  assert.deepEqual(translationBlocks(["a".repeat(2600)]).map(v=>v.length),[1200,1200,200]);
  assert.deepEqual(translationBlocks([]),[]);
});
