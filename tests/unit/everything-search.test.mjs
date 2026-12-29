import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatModified, formatSize, sortByModifiedDesc,
} from "../../src/features/disk-management/searchFormat.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const hit = (path, modifiedMs, size = 1, isDir = false) => ({
  path, name: path.split(/[\\/]/).pop(), isDir, size, modifiedMs,
});

test("search results show newest modified first with human-readable metadata", () => {
  const hits = [
    hit("C:\\old.txt", 1_700_000_000_000),
    hit("D:\\new.pdf", 1_800_000_000_000),
    hit("F:\\folder", 1_900_000_000_000, 0, true),
  ];
  assert.deepEqual(sortByModifiedDesc(hits).map((item) => item.path),
    ["F:\\folder", "D:\\new.pdf", "C:\\old.txt"]);
  assert.equal(hits[0].path, "C:\\old.txt", "sorting must not mutate the input");

  assert.equal(formatSize(0, false), "0 B");
  assert.equal(formatSize(512, false), "512 B");
  assert.equal(formatSize(2_048, false), "2.0 KB");
  assert.equal(formatSize(10 * 1_048_576, false), "10 MB");
  assert.equal(formatSize(1_000, true), "—");
  assert.equal(formatModified(0, "en-US"), "—");
  assert.match(formatModified(1_767_225_600_000, "en-US"), /2026/);
});

test("Everything IPC backend uses IPC2 with date-modified descending sort", () => {
  const ipc = read("../../src-tauri/src/everything/ipc.rs") + read("../../src-tauri/src/win32/everything_ipc.rs");
  for (const token of [
    'COPYDATA_QUERY2_W: usize = 18', 'SORT_DATE_MODIFIED_DESCENDING: u32 = 14',
    'REQUEST_NAME', 'REQUEST_PATH', 'REQUEST_SIZE', 'REQUEST_DATE_MODIFIED',
    'QUERY2_HEADER: usize = 28', 'LIST2_HEADER: usize = 20', 'ITEM2_SIZE: usize = 8',
    'sized_wide_at', 'filetime_to_unix_ms', 'sort_by_key', 'parse_list',
    'COPYDATASTRUCT', 'SendMessageTimeoutW', 'dispatch_pending_messages',
    'EVERYTHING_TASKBAR_NOTIFICATION', 'ITEM_FOLDER',
  ]) {
    assert.ok(ipc.includes(token), `IPC client lost ${token}`);
  }
  assert.ok(!ipc.includes('COPYDATA_QUERY_W: usize = 2'), "IPC1 query is gone");
  const module = read("../../src-tauri/src/everything/mod.rs");
  for (const command of ["everything_search", "everything_open_path", "everything_reveal_path"]) {
    assert.ok(module.includes(command), `missing command ${command}`);
  }
  assert.ok(module.includes("absolute_path"), "open/reveal must validate absolute paths");
  assert.ok(module.includes("modified_ms") && module.includes("size"), "hit carries metadata");
  const lib = read("../../src-tauri/src/lib.rs");
  assert.ok(lib.includes("mod everything;") && lib.includes("; everything"));
});

test("the search box is tab-independent and spans the panel with metadata columns", () => {
  const panel = read("../../src/features/disk-management/DiskManagementPanel.tsx");
  assert.ok(panel.includes("<DiskSearch onConfirmOpen={setOpening} />"), "open risky hits only after confirmation");
  assert.ok(panel.includes("disk-mgmt-tab-action"), "refresh button moved");
  const search = read("../../src/features/disk-management/DiskSearch.tsx");
  for (const token of ["searchEverything", "openEverythingPath", "revealEverythingPath",
    "sortByModifiedDesc", "formatModified", "formatSize", "DEBOUNCE_MS", "Escape", "Enter",
    'role="listbox"', "disk-mgmt-search__modified", "disk-mgmt-search__size"]) {
    assert.ok(search.includes(token), `search box lost ${token}`);
  }
  for (const gone of ["filterByDrives", "useLocalDisk", "useExternalStorage", "DiskTab", "letters"]) {
    assert.ok(!search.includes(gone), `search box still depends on ${gone}`);
  }
  const css = read("../../src/features/disk-management/DiskSearch.css");
  assert.ok(css.includes("left: 10px") && css.includes("right: 10px"), "results must span the panel");
  assert.ok(css.includes("white-space: normal"), "long names must wrap instead of ellipsis");
  const panelCss = read("../../src/features/disk-management/DiskManagementPanel.css");
  assert.ok(panelCss.includes("position: relative"), "tab row must anchor the result panel");
  const copy = read("../../src/i18n/sections/diskManagement.ts");
  // Five locale blocks; the type declaration starts with `title: string;`, so
  // anchor on the first quoted value to avoid swallowing the zhCN object.
  const blocks = [...copy.matchAll(/^  search: \{\r?\n(    title: "[\s\S]*?)^  \},\r?\n\};/gm)].map((match) => match[1]);
  assert.equal(blocks.length, 5);
  for (const key of ["title:", "placeholder:", "clear:", "close:", "searching:", "noResults:",
    "notRunning:", "failed:", "results:", "sortHint:", "nameColumn:", "modifiedColumn:",
    "sizeColumn:", "reveal:", "openRiskTitle:", "openRiskHint:"]) {
    for (const block of blocks) {
      assert.ok(block.includes(key), `search key ${key} is missing in one of the five locales`);
    }
  }
  for (const block of blocks) {
    assert.ok(!block.includes("noDrives:"), "the tab-scoped noDrives copy is gone");
  }
});

test("the search box stays inside the island and uses a dark scrollbar", () => {
  const css = read("../../src/features/disk-management/DiskSearch.css");
  for (const token of ["flex: 0 1 230px", "min-width: 96px", "max-width: 230px",
    "color-scheme: dark", "scrollbar-color:", "::-webkit-scrollbar-thumb"]) {
    assert.ok(css.includes(token), `search box lost ${token}`);
  }
  assert.ok(!css.includes("flex: none;\n  width: 230px"),
    "a fixed non-shrinking width pushes the box past the island at high DPI");
  const panelCss = read("../../src/features/disk-management/DiskManagementPanel.css");
  assert.ok(/^\.disk-mgmt-tabs \{[\s\S]*?min-width: 0;/m.test(panelCss),
    "tab row must be allowed to shrink");
  assert.ok(panelCss.includes(".disk-mgmt-tab { flex: none; min-width: 0; }"),
    "tab labels keep their full text while only the search box shrinks");
});

test("island header shows the plugin icon, not the old removable drive", () => {
  const icons = read("../../src/features/appearance/pageIcons.ts");
  assert.ok(icons.includes("DiskManagementIcon"), "island page button still uses the old icon");
  assert.ok(!icons.includes("HardDiskIcon"));
  const lines = read("../../src/features/plugins/pluginLineIcons.ts");
  assert.ok(lines.includes('"externalStorage": DiskManagementIcon'));
});
