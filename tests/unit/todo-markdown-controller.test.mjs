import assert from "node:assert/strict";
import test from "node:test";
import { baselineFromSignature, createTodoMarkdownSync } from "../../src/features/todos/todoMarkdownSync.ts";
import { formatSyncedTodoDocument, formatTodoDocumentAsMarkdown, getTodoSignature } from "../../src/features/todos/markdown.ts";

const task = (title, id = title) => ({ id, title, completed: false, createdAt: 1 });
const document = (titles, dailyNote = "") => ({ todos: titles.map(title => task(title)), dailyNote });

function harness(baseline = document(["a", "b"]), text = "- [ ] a\n- [ ] b", restart) {
  let now = 10_000;
  let serial = 0;
  let local = { document: structuredClone(baseline), editedAt: 0 };
  let disk = restart?.disk ?? { filePath: "D:/notes/2026-11-19.md", content: text, version: text === null ? null : "v0", modifiedAt: 1000 };
  let editing = false;
  let beforeWrite = () => {};
  let beforeRead = () => {};
  const writes = [], applied = [], saved = [];
  const sync = createTodoMarkdownSync({
    baseline,
    clearedFile: restart?.clearedFile,
    getLocal: () => local,
    isEditing: () => editing,
    now: () => now,
    createId: () => `new-${++serial}`,
    read: async () => { await beforeRead(); return { ...disk }; },
    write: async (content, version, recovery) => {
      await beforeWrite();
      if (disk.version !== version) return { saved: false, snapshot: { ...disk } };
      writes.push({ content, recovery });
      disk = { ...disk, content, version: `v${++serial}`, modifiedAt: now };
      return { saved: true, snapshot: { ...disk } };
    },
    apply: document => { local = { ...local, document }; applied.push(document); },
    onSaved: (document, path, clearedFile) => saved.push({ document, path, clearedFile }),
  });
  return {
    sync, writes, applied, saved,
    local: () => local.document, disk: () => disk,
    advance: (ms = 1500) => { now += ms; },
    edit: document => { local = { document, editedAt: now }; },
    external: (content, modifiedAt = now) => { disk = { ...disk, content, version: content === null ? null : `v${++serial}`, modifiedAt }; },
    setEditing: value => { editing = value; },
    beforeWrite: fn => { beforeWrite = fn; },
    beforeRead: fn => { beforeRead = fn; },
    stable: async () => { await sync.poll(); now += 1500; return sync.poll(); },
  };
}

test("unchanged and self-written files do not apply or write on subsequent polls", async () => {
  const h = harness();
  await h.stable();
  assert.equal(h.applied.length, 0);
  assert.equal(h.writes.length, 0);
  h.edit(document(["a", "b", "island new"]));
  await h.sync.save();
  assert.equal(h.writes.length, 1);
  for (let i = 0; i < 5; i++) await h.sync.poll();
  const saves = h.saved.length;
  h.external(h.disk().content); // The final native handle close can advance mtime alone.
  await h.stable();
  assert.equal(h.writes.length, 1);
  assert.equal(h.applied.length, 0);
  assert.equal(h.saved.length, saves);
});

test("stable external changes import once, preserve IDs and are marked saved", async () => {
  const h = harness();
  await h.stable();
  h.external("* [X] b\n- a\n- new\n\n## Notes\nexternal");
  await h.sync.poll();
  assert.deepEqual(h.local().todos.map(t => t.title), ["a", "b"]);
  h.advance();
  await h.sync.poll();
  assert.deepEqual(h.local().todos.map(t => [t.id, t.completed]), [["b", true], ["a", false], ["new-2", false]]);
  assert.equal(h.local().dailyNote, "## Notes\nexternal");
  assert.equal(h.writes.length, 0);
  assert.equal(h.applied.length, 1);
  await h.sync.save();
  assert.equal(h.writes.length, 0);
});

test("autosave reads first and merges pending file edits with unsaved island additions", async () => {
  const h = harness();
  await h.stable();
  h.edit(document(["island new", "a", "b"]));
  h.external("- [x] b\n- [ ] a\n- remote new");
  assert.equal((await h.sync.save()).deferred, true);
  assert.equal(h.writes.length, 0);
  h.advance();
  await h.sync.poll();
  assert.deepEqual(h.local().todos.map(t => t.title), ["b", "a", "remote new", "island new"]);
  assert.equal(h.local().todos[0].completed, true);
  assert.match(h.disk().content, /remote new/);
  assert.match(h.disk().content, /island new/);
});

test("empty/truncated/removed files block autosave without clearing local data", async () => {
  for (const external of ["", "- [ ] a\n- [", null]) {
    const h = harness();
    await h.stable();
    h.edit(document(["a", "b", "local"]));
    h.external(external);
    await h.stable();
    assert.equal((await h.sync.save()).blocked, true);
    assert.deepEqual(h.local().todos.map(t => t.title), ["a", "b", "local"]);
    assert.equal(h.writes.length, 0);
    h.external("- [x] b\n- a");
    await h.stable();
    assert.ok(h.local().todos.find(t => t.title === "local"));
  }
});

test("title/note editing defers both import and writes, then merges the committed draft", async () => {
  const h = harness();
  await h.stable();
  h.setEditing(true);
  h.external("- [x] a\n- b");
  await h.stable();
  assert.equal(h.applied.length, 0);
  assert.equal((await h.sync.save()).deferred, true);
  h.edit({ todos: [task("draft committed", "a"), task("b")], dailyNote: "" });
  h.setEditing(false);
  await h.stable();
  h.advance();
  await h.sync.poll();
  assert.equal(h.local().todos[0].title, "draft committed");
  assert.equal(h.local().todos[0].completed, true);
});

test("conflicts choose the newer side and write recovery before applying", async () => {
  for (const newer of ["island", "file"]) {
    const h = harness(document(["a"], "base"), "- a\n\nbase");
    await h.stable();
    h.edit(document(["a"], "island note"));
    h.external("- a\n\nfile note", newer === "file" ? 20_000 : 1000);
    await h.stable();
    assert.equal(h.writes[0].recovery, "- [ ] a\n\nisland note");
    assert.equal(h.local().dailyNote, `${newer} note`);
  }
});

test("a replacement during a conditional save is never overwritten", async () => {
  const h = harness();
  await h.stable();
  h.edit(document(["local", "a", "b"]));
  h.beforeWrite(() => { h.external("- a\n- b\n- racing file edit"); h.beforeWrite(() => {}); });
  assert.equal((await h.sync.save()).deferred, true);
  assert.equal(h.writes.length, 0);
  assert.match(h.disk().content, /racing file edit/);
  await h.stable();
  assert.match(h.disk().content, /racing file edit/);
  assert.match(h.disk().content, /local/);
});

test("local edits committed during IPC survive the imported change", async () => {
  const h = harness();
  await h.stable();
  h.edit(document(["a", "b", "local before write"]));
  h.external("- [x] a\n- b");
  h.beforeWrite(() => { h.edit(document(["a", "b", "local before write", "local during write"])); h.beforeWrite(() => {}); });
  await h.stable();
  assert.deepEqual(h.local().todos.map(t => t.title), ["a", "b", "local before write", "local during write"]);
  assert.equal(h.local().todos[0].completed, true);
  await h.sync.save();
  assert.match(h.disk().content, /local during write/);
});

test("dispose during a read cancels imports and further writes for an old day/path", async () => {
  const h = harness();
  h.beforeRead(() => h.sync.dispose());
  await h.sync.poll();
  h.advance();
  await h.sync.save();
  assert.equal(h.applied.length, 0);
  assert.equal(h.writes.length, 0);
});

test("a title editor opened during IPC stays mounted until its draft commits", async () => {
  const h = harness();
  await h.stable();
  h.edit(document(["a", "b", "local"]));
  h.external("- b");
  h.beforeWrite(() => { h.setEditing(true); h.beforeWrite(() => {}); });
  await h.stable();
  assert.ok(h.local().todos.some(todo => todo.id === "a"));
  assert.equal(h.applied.length, 0);
  h.edit({ todos: [task("draft", "a"), task("b"), task("local")], dailyNote: "" });
  h.setEditing(false);
  await h.sync.save();
  assert.ok(h.local().todos.some(todo => todo.title === "draft"));
  assert.match(h.disk().content, /draft/);
  assert.ok(h.writes[h.writes.length - 1].recovery);
});

test("missing daily file is created from current island data", async () => {
  const h = harness(document(["a"]), null);
  await h.sync.save();
  assert.equal(h.disk().content, "- [ ] a");
});

test("legacy unmarked file equal to the old local format is left untouched, then edits write the new format", async () => {
  const legacyText = "- [ ] 写周报\n\n- 会议纪要\n- 别忘了备份";
  for (const lineEnding of ["\n", "\r\n"]) {
    const baseline = document(["写周报"], "- 会议纪要\n- 别忘了备份");
    const h = harness(baseline, legacyText.replace(/\n/g, lineEnding) + lineEnding);
    await h.stable();
    assert.equal(h.applied.length, 0);
    assert.equal(h.writes.length, 0);
    assert.deepEqual(h.local(), baseline);
    assert.equal(h.disk().content, legacyText.replace(/\n/g, lineEnding) + lineEnding);
    h.edit(document(["写周报", "新待办"], "- 会议纪要\n- 别忘了备份"));
    await h.sync.save();
    assert.equal(h.writes.length, 1);
    assert.equal(h.writes[0].content, "- [ ] 写周报\n- [ ] 新待办\n\n<!-- fly-island:note -->\n- 会议纪要\n- 别忘了备份");
    assert.equal(h.local().dailyNote, "- 会议纪要\n- 别忘了备份");
  }
});

test("explicit save after an island edit writes when disk still holds the baseline legacy format", async () => {
  const legacyText = "- [ ] 写周报\n\n- 会议纪要\n- 别忘了备份";
  const baseline = document(["写周报"], "- 会议纪要\n- 别忘了备份");
  const h = harness(baseline, legacyText + "\n");
  h.edit(document(["写周报", "岛内新增"], "- 会议纪要\n- 别忘了备份"));
  await h.sync.poll();
  assert.equal(h.writes.length, 0);
  h.advance();
  await h.sync.save();
  assert.equal(h.writes.length, 1);
  assert.match(h.writes[0].content, /岛内新增/);
  assert.match(h.writes[0].content, /<!-- fly-island:note -->/);
});

test("legacy file matching the current local document is not applied either", async () => {
  const edited = document(["写周报", "added on island"], "- 会议纪要");
  const h = harness(document(["写周报"], "old"), "- [ ] 写周报\n- [ ] added on island\n\n- 会议纪要\n");
  h.edit(edited);
  await h.stable();
  assert.equal(h.applied.length, 0);
  assert.deepEqual(h.local(), edited);
  assert.equal(h.writes.length, 0);
  await h.sync.poll();
  await h.sync.save();
  assert.equal(h.writes.length, 0);
  assert.deepEqual(h.saved.map(entry => entry.document), [edited]);
});

test("legacy detection cannot authorize overwriting a truncated or corrupt file", async () => {
  for (const text of ["", "  \r\n", "\uFEFF\r\n", "\uFFFD", "- \u0000"]) {
    const h = harness(document([], text), text);
    h.edit(document(["pending"]));
    assert.equal((await h.stable()).blocked, true, JSON.stringify(text));
    assert.equal((await h.sync.save()).blocked, true);
    assert.equal(h.writes.length, 0);
    assert.equal(h.saved.length, 0);
  }
});

test("a truncated marker cannot erase the note or tasks", async () => {
  const before = document(["keep", "also keep"], "- important");
  const marker = "<!-- fly-island:note -->";
  const fragments = Array.from(marker, (_, i) => `- [ ] keep\n\n${marker.slice(0, i + 1)}`);
  for (const text of [marker, `- [ ] keep\n\n${marker}\n `, ...fragments]) {
    const h = harness(before, text);
    assert.equal((await h.stable()).blocked, true);
    assert.deepEqual(h.local(), before);
    assert.equal(h.writes.length, 0);
  }
});

for (const both of [false, true]) test(`clearing ${both ? "both sides" : "on the island"} keeps zero bytes and allows a verified restart`, async () => {
  const before = document(["keep"], "- [ ] a note");
  const h = harness(before, formatSyncedTodoDocument(before.todos, before.dailyNote));
  await h.stable();
  h.edit(document([], " \n\t"));
  if (both) h.external("");
  await h.sync.save();
  await h.stable();
  assert.equal(h.writes.length, both ? 0 : 1);
  assert.equal(h.disk().content, "");
  assert.equal(h.saved.at(-1).clearedFile, JSON.stringify([h.disk().filePath, h.disk().version]));
  const saved = h.saved.at(-1).document;
  const date = "2026-11-19";
  const signature = getTodoSignature(date, saved.todos, saved.dailyNote);
  h.sync.dispose();
  const next = document(["new"], "- [x] still a note");
  const restart = { disk: h.disk(), clearedFile: h.saved.at(-1).clearedFile };
  const restarted = harness(baselineFromSignature(date, signature, next), "", restart);
  restarted.edit(next);
  await restarted.stable();
  await restarted.stable();
  assert.equal(restarted.writes.length, 1);
  assert.equal(restarted.disk().content, formatSyncedTodoDocument(next.todos, next.dailyNote));
  assert.deepEqual(restarted.local(), next);
  assert.equal(restarted.saved.at(-1).clearedFile, null);
  assert.equal(formatTodoDocumentAsMarkdown([], ""), "");
  assert.equal(formatTodoDocumentAsMarkdown([], next.dailyNote), next.dailyNote);
  for (const change of [{ version: "other" }, { filePath: "D:/elsewhere/2026-11-19.md" }, { content: " " }, { modifiedAt: null }]) {
    const other = harness(saved, "", { ...restart, disk: { ...restart.disk, ...change } });
    other.edit(next);
    assert.equal((await other.stable()).blocked, true);
    assert.equal(other.writes.length, 0);
  }
});

test("an external short note is accepted without losing tasks", async () => {
  const h = harness(document(["keep"], "previous"), "<");
  await h.stable();
  assert.deepEqual(h.local(), document(["keep"], "<"));
  assert.equal(h.writes.length, 0);
});

test("a clear records the closed handle version and an editor can then append without a sync loop", async () => {
  const h = harness();
  await h.stable();
  h.edit(document([]));
  h.beforeRead(() => {
    if (h.writes.length) {
      h.external(""); // Closing the native write handle updates mtime.
      h.beforeRead(() => {});
    }
  });
  await h.sync.save();
  assert.equal(h.saved.at(-1).clearedFile, JSON.stringify([h.disk().filePath, h.disk().version]));
  const restart = { disk: h.disk(), clearedFile: h.saved.at(-1).clearedFile };
  h.sync.dispose();
  const fresh = harness(document([]), "", restart);
  await fresh.stable();
  assert.equal(fresh.saved.at(-1).clearedFile, restart.clearedFile);
  fresh.external("- [x] new\r\n\r\n<!-- fly-island:note -->\r\n- note");
  await fresh.stable();
  await fresh.stable();
  assert.equal(fresh.local().dailyNote, "- note");
  assert.equal(fresh.local().todos[0].completed, true);
  assert.equal(fresh.applied.length, 1);
  assert.equal(fresh.writes.length, 0);
  assert.equal(fresh.saved.at(-1).clearedFile, null);
});

test("a new external zero-byte version immediately after a clear blocks the next save", async () => {
  const h = harness();
  await h.stable();
  h.edit(document([]));
  await h.sync.save();
  h.external("");
  h.edit(document(["pending"]));
  assert.equal((await h.stable()).blocked, true);
  assert.equal(h.writes.length, 1);
  assert.deepEqual(h.local(), document(["pending"]));
});

test("an externally emptied file never authorizes a pending save even with an empty baseline", async () => {
  for (const text of ["", " \n", "\uFEFF\r\n"]) {
    const h = harness(document([]), text);
    h.edit(document([], "- keep"));
    assert.equal((await h.stable()).blocked, true);
    assert.equal(h.writes.length, 0);
  }
});

test("the former empty-day marker is ordinary user content, including when edited outside", async () => {
  const marker = "<!-- fly-island:empty -->";
  for (const note of [marker, `${marker}\n- [x] literal`]) {
    const h = harness(document(["keep"], "previous note"), note);
    await h.stable();
    await h.stable();
    assert.deepEqual(h.local(), document(["keep"], note));
    assert.equal(h.writes.length, 0);
    assert.equal(formatSyncedTodoDocument([], note), note);
  }
});

test("a second external truncation cannot reuse an earlier intentional clear", async () => {
  const h = harness();
  await h.stable();
  h.edit(document([]));
  await h.sync.save();
  h.external("- [ ] editor");
  await h.stable();
  h.external("");
  h.edit(document(["editor", "pending"]));
  assert.equal((await h.stable()).blocked, true);
  assert.equal(h.writes.length, 1);
});

test("unmarked file that does not match local legacy output keeps the existing parse behavior", async () => {
  const h = harness(document(["a"]), "- [ ] a\n\n- note line");
  await h.stable();
  assert.deepEqual(h.local().todos.map(t => t.title), ["a", "note line"]);
  assert.equal(h.local().dailyNote, "");
});

test("restart recovers the last common signature, invalid or other-day values fall back", () => {
  const current = document(["a", "new"]);
  const signature = getTodoSignature("2026-11-19", current.todos.slice(0, 1), "old note");
  assert.deepEqual(baselineFromSignature("2026-11-19", signature, current), { todos: [current.todos[0]], dailyNote: "old note" });
  for (const value of [null, "{", "null", "{}", '{"date":"2026-11-19","todos":[null],"dailyNote":""}', signature]) {
    assert.equal(baselineFromSignature("2026-11-20", value, current), current);
  }
});
