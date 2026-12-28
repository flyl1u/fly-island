import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  driveLetter, filterByDrives,
} from "../../src/features/disk-management/searchFilter.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const hit = (path, isDir = false) => ({ path, name: path.split(/[\\/]/).pop(), isDir });

test("Everything hits are narrowed to the volumes of the active tab", () => {
  assert.equal(driveLetter("D:\\Work\\a.pdf"), "D");
  assert.equal(driveLetter("c:/Users/a.txt"), "C");
  assert.equal(driveLetter("\\\\server\\share\\a.txt"), "");
  assert.equal(driveLetter("relative.txt"), "");

  const hits = [
    hit("C:\\Windows\\a.txt"),
    hit("D:\\Work\\b.pdf"),
    hit("F:\\usb\\c.docx", true),
    hit("\\\\nas\\share\\d.txt"),
  ];
  assert.deepEqual(filterByDrives(hits, ["C", "D"]).map((item) => item.path),
    ["C:\\Windows\\a.txt", "D:\\Work\\b.pdf"]);
  assert.deepEqual(filterByDrives(hits, ["f"]).map((item) => item.path), ["F:\\usb\\c.docx"]);
  assert.deepEqual(filterByDrives(hits, []), []);
  assert.equal(hits.length, 4, "filtering must not mutate the input");
});

test("Everything IPC backend uses the documented IPC1 Unicode layout", () => {
  const ipc = read("../../src-tauri/src/everything/ipc.rs");
  for (const token of [
    'EVERYTHING_TASKBAR_NOTIFICATION', 'COPYDATA_QUERY_W: usize = 2', 'REPLY_MESSAGE: usize = 0',
    'COPYDATASTRUCT', 'SendMessageTimeoutW', 'dispatch_pending_messages',
    'LIST_HEADER: usize = 28', 'ITEM_SIZE: usize = 12', 'ITEM_FOLDER', 'parse_list', 'wide_at',
  ]) {
    assert.ok(ipc.includes(token), `IPC client lost ${token}`);
  }
  const module = read("../../src-tauri/src/everything/mod.rs");
  for (const command of ["everything_search", "everything_open_path", "everything_reveal_path"]) {
    assert.ok(module.includes(command), `missing command ${command}`);
  }
  assert.ok(module.includes("absolute_path"), "open/reveal must validate absolute paths");
  const lib = read("../../src-tauri/src/lib.rs");
  assert.ok(lib.includes("mod everything;") && lib.includes("; everything"));
});

test("the search box sits in the tab row and is localised in five languages", () => {
  const panel = read("../../src/features/disk-management/DiskManagementPanel.tsx");
  assert.ok(panel.includes("<DiskSearch tab={tab} />"), "search box is not in the tab row");
  assert.ok(panel.includes("disk-mgmt-tab-action"), "refresh button moved");
  const search = read("../../src/features/disk-management/DiskSearch.tsx");
  for (const token of ["searchEverything", "openEverythingPath", "revealEverythingPath",
    "filterByDrives", "DEBOUNCE_MS", "Escape", "Enter", "role=\"listbox\""]) {
    assert.ok(search.includes(token), `search box lost ${token}`);
  }
  const copy = read("../../src/i18n/sections/diskManagement.ts");
  // Five locale blocks (the type declaration ends with `};`, not `},`).
  const blocks = [...copy.matchAll(/^  search: \{([\s\S]*?)^  \},\r?\n\};/gm)].map((match) => match[1]);
  assert.equal(blocks.length, 5);
  for (const key of ["placeholder:", "clear:", "searching:", "noResults:", "noDrives:",
    "notRunning:", "failed:", "results:", "reveal:"]) {
    for (const block of blocks) {
      assert.ok(block.includes(key), `search key ${key} is missing in one of the five locales`);
    }
  }
});

test("island header shows the plugin icon, not the old removable drive", () => {
  const icons = read("../../src/features/appearance/pageIcons.ts");
  assert.ok(icons.includes("DiskManagementIcon"), "island page button still uses the old icon");
  assert.ok(!icons.includes("HardDiskIcon"));
  const lines = read("../../src/features/plugins/pluginLineIcons.ts");
  assert.ok(lines.includes('"externalStorage": DiskManagementIcon'));
});
