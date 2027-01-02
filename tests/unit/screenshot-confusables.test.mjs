import assert from "node:assert/strict";
import test from "node:test";
import { confusablesFor, hasConfusables } from "../../src/features/screenshot/confusables.ts";

test("confusable characters expose look-alike replacements", () => {
  assert.deepEqual(confusablesFor("I").sort(), ["1", "l", "|"].sort());
  assert.ok(confusablesFor("0").includes("O") && confusablesFor("O").includes("0"));
  assert.ok(confusablesFor(",").includes("，"));
  assert.deepEqual(confusablesFor("中"), []);
  assert.equal(hasConfusables("1"), true);
  assert.equal(hasConfusables("Z"), true);
});