import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/features/appearance/settings.ts";
import { FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults.ts";
import { INITIAL_UNSEEN_MESSAGES, noteMessageArrival, viewMessages, breathesTuckedLine } from "../../src/windows/island/unseenMessages.ts";

test("a newer receipt marks unseen; preview expiry, older messages and sample previews do not change it", () => {
  assert.equal(INITIAL_UNSEEN_MESSAGES.hasUnseenMessages, false);
  assert.equal(noteMessageArrival(INITIAL_UNSEEN_MESSAGES, null), INITIAL_UNSEEN_MESSAGES);
  assert.equal(noteMessageArrival(INITIAL_UNSEEN_MESSAGES, 0), INITIAL_UNSEEN_MESSAGES, "settings sample");
  const first = noteMessageArrival(INITIAL_UNSEEN_MESSAGES, 100);
  assert.deepEqual(first, { latestReceivedAt: 100, hasUnseenMessages: true });
  for (const receivedAt of [null, 99, 100]) assert.equal(noteMessageArrival(first, receivedAt), first);
  assert.deepEqual(noteMessageArrival(first, 101), { latestReceivedAt: 101, hasUnseenMessages: true });
  assert.equal(INITIAL_UNSEEN_MESSAGES.hasUnseenMessages, false, "a new window starts clear");
});

test("viewing clears the marker, not the last receipt; a held preview cannot re-mark itself", () => {
  const seen = viewMessages(noteMessageArrival(INITIAL_UNSEEN_MESSAGES, 100));
  assert.deepEqual(seen, { latestReceivedAt: 100, hasUnseenMessages: false });
  assert.equal(viewMessages(seen), seen);
  for (const receivedAt of [null, 100, 99]) assert.equal(noteMessageArrival(seen, receivedAt), seen);
  assert.deepEqual(noteMessageArrival(seen, 101), { latestReceivedAt: 101, hasUnseenMessages: true });
});

test("unseen-message switches have independent defaults for old, new and invalid configurations", () => {
  for (const settings of [DEFAULT_SETTINGS, FIRST_LAUNCH_SETTINGS, normalizeSettings({})]) {
    assert.equal(settings.keepVisibleWhileUnseenMessages, false);
    assert.equal(settings.breatheTuckedLineForUnseen, true);
    assert.equal(settings.unseenBreatheSeconds, 3);
  }
  for (const value of [undefined, null, 0, 1, "true", "false"]) {
    const settings = normalizeSettings({ keepVisibleWhileUnseenMessages: value, breatheTuckedLineForUnseen: value });
    assert.equal(settings.keepVisibleWhileUnseenMessages, false);
    assert.equal(settings.breatheTuckedLineForUnseen, true);
  }
  const chosen = normalizeSettings({ keepVisibleWhileUnseenMessages: true, breatheTuckedLineForUnseen: false, unseenBreatheSeconds: 1.5 });
  assert.equal(chosen.keepVisibleWhileUnseenMessages, true);
  assert.equal(chosen.breatheTuckedLineForUnseen, false);
  assert.equal(chosen.unseenBreatheSeconds, 1.5);
  assert.equal(normalizeSettings({ unseenBreatheSeconds: 0.1 }).unseenBreatheSeconds, 0.5);
  assert.equal(normalizeSettings({ unseenBreatheSeconds: 99 }).unseenBreatheSeconds, 6);
  assert.equal(normalizeSettings({ unseenBreatheSeconds: "fast" }).unseenBreatheSeconds, 3);
});

test("only an unseen message in line mode, with animation enabled and outside game mode, breathes", () => {
  for (const tuckStyle of ["line", "edge", "hidden"]) for (const enabled of [false, true])
    for (const tucked of [false, true]) for (const unseen of [false, true]) for (const game of [false, true]) {
      assert.equal(breathesTuckedLine({ tuckStyle, breatheTuckedLineForUnseen: enabled }, tucked, unseen, game),
        tuckStyle === "line" && enabled && tucked && unseen && !game);
    }
});
