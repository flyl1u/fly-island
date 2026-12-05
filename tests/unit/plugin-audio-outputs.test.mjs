import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { hasAudioOutputSettings, parsePluginAudioSnapshot } from "../../src/features/plugins/audioOutputs.ts";

const manifest = JSON.parse(readFileSync(new URL("../../plugins/wireless-battery/fly-island-plugin.json", import.meta.url)));
test("only catalog-declared audio adapters with the complete v1 contract get selectors", () => {
  assert.equal(hasAudioOutputSettings("wireless-battery", manifest), true);
  assert.equal(hasAudioOutputSettings("unknown-plugin", manifest), false);
  assert.equal(hasAudioOutputSettings("wireless-battery", { ...manifest, settings: [] }), false);
  assert.equal(hasAudioOutputSettings("wireless-battery", { ...manifest, permissions: [] }), false);
  assert.equal(hasAudioOutputSettings("wireless-battery", { ...manifest, actions: [] }), false);
});
test("audio results preserve names and actual defaults but reject malformed or excessive data", () => {
  const snapshot = { devices: [{ id: "speakers", name: "Desk speakers" }], currentId: "speakers", error: null };
  assert.deepEqual(parsePluginAudioSnapshot(snapshot), snapshot);
  for (const invalid of [null, {}, { ...snapshot, devices: [{ id: "", name: "A" }] },
    { ...snapshot, devices: [snapshot.devices[0], snapshot.devices[0]] },
    { ...snapshot, devices: Array(129).fill(snapshot.devices[0]) }, { ...snapshot, currentId: 4 },
    { ...snapshot, devices: [{ id: "bad\0id", name: "A" }] }, { ...snapshot, devices: [{ id: "a", name: "x".repeat(513) }] },
    { ...snapshot, error: {} }, { ...snapshot, devices: "not a list" }]) {
    assert.equal(parsePluginAudioSnapshot(invalid), null);
  }
  assert.equal(parsePluginAudioSnapshot({ ...snapshot, error: "rollback-failed" }).error, "rollback-failed");
});
