import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { prepareWirelessBattery } from "../../scripts/release/prepare-wireless-battery.mjs";

const repository = "https://github.com/ferloom/Wireless-Device-Battery-Monitor";
const original = "a".repeat(40), latest = "b".repeat(40);

function cache(root, commit) {
  const directory = join(root, "plugins/wireless-battery/target/upstream");
  const version = join(directory, "versions", commit);
  mkdirSync(version, { recursive: true });
  const bytes = Buffer.from(`Reader ${commit}`);
  writeFileSync(join(directory, "active.txt"), commit);
  writeFileSync(join(version, "batteryhub-json.exe"), bytes);
  writeFileSync(join(version, "upstream.json"), JSON.stringify({ repository, commit, sha256: createHash("sha256").update(bytes).digest("hex") }));
  writeFileSync(join(version, "source.zip"), "corresponding source");
  writeFileSync(join(version, "LICENSE"), "license");
}

function fixture(t, version = "0.2.2") {
  const root = mkdtempSync(join(tmpdir(), "fly-upstream-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "plugins/wireless-battery");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "fly-island-plugin.json"), JSON.stringify({ id: "wireless-battery", version, unrelated: true }, null, 2));
  writeFileSync(join(directory, "Cargo.toml"), `[package]\nname = "wireless-battery"\nversion = "${version}"\n[dependencies]\nexample = "1"\n`);
  writeFileSync(join(root, "plugins/Cargo.lock"), `version = 4\n\n[[package]]\nname = "unrelated"\nversion = "1.2.3"\n\n[[package]]\nname = "wireless-battery"\nversion = "${version}"\ndependencies = ["unrelated"]\n`);
  writeFileSync(join(directory, "upstream-release.json"), JSON.stringify({ repository, commit: original, pluginVersion: version }, null, 2));
  cache(root, original);
  const files = () => ["plugins/wireless-battery/fly-island-plugin.json", "plugins/wireless-battery/Cargo.toml", "plugins/Cargo.lock", "plugins/wireless-battery/upstream-release.json"].map((name) => readFileSync(join(root, name), "utf8"));
  return { root, directory, files };
}

test("the pinned build uses the recorded cache without querying upstream or touching tracked files", (t) => {
  const { root, files } = fixture(t);
  const before = files();
  const result = prepareWirelessBattery({ root, run() { assert.fail("a prepared cache needs no external command"); } });
  assert.deepEqual(result, { changed: false, commit: original, version: "0.2.2" });
  assert.deepEqual(files(), before);
});

test("an explicit refresh queries HEAD without rebuilding an unchanged reader", (t) => {
  const { root, files } = fixture(t);
  const before = files();
  const result = prepareWirelessBattery({ root, refresh: true, run(command, args) {
    assert.equal(command, "git");
    assert.deepEqual(args, ["ls-remote", `${repository}.git`, "HEAD"]);
    return `${original}\tHEAD\n`;
  } });
  assert.deepEqual(result, { changed: false, commit: original, version: "0.2.2" });
  assert.deepEqual(files(), before);
});

test("a newer reader builds the resolved commit, bumps only the plugin and is idempotent", (t) => {
  const { root, directory, files } = fixture(t);
  const before = files();
  let builds = 0;
  const run = (command, args) => {
    if (command === "git") return `${latest}\tHEAD\n`;
    builds += 1;
    assert.equal(command, "powershell.exe");
    assert.equal(args.at(-2), "-Revision");
    assert.equal(args.at(-1), latest);
    assert.deepEqual(files(), before, "version files stay untouched until the build succeeds");
    cache(root, latest);
    return "";
  };
  assert.deepEqual(prepareWirelessBattery({ root, refresh: true, run }), { changed: true, commit: latest, version: "0.2.3" });
  const after = files();
  assert.equal(JSON.parse(after[0]).version, "0.2.3");
  assert.equal(JSON.parse(after[0]).unrelated, true);
  assert.match(after[1], /version = "0.2.3"/);
  assert.match(after[2], /name = "wireless-battery"\nversion = "0.2.3"/);
  assert.match(after[2], /name = "unrelated"\nversion = "1.2.3"/);
  assert.equal(JSON.parse(readFileSync(join(directory, "upstream-release.json"))).commit, latest);
  assert.equal(prepareWirelessBattery({ root, refresh: true, run }).changed, false);
  assert.deepEqual(files(), after);
  assert.equal(builds, 1);
});

test("failed upstream fetch/build leaves all tracked release files unchanged", (t) => {
  const { root, files } = fixture(t);
  const before = files();
  assert.throws(() => prepareWirelessBattery({ root, refresh: true, run() { throw new Error("network unavailable"); } }), /network unavailable/);
  assert.throws(() => prepareWirelessBattery({ root, refresh: true, run(command) {
    if (command === "git") return `${latest}\tHEAD`;
    throw new Error("reader build failed");
  } }), /reader build failed/);
  assert.deepEqual(files(), before);
});

test("prepared builds reject a different reader or broken integrity without network access", (t) => {
  const { root, directory } = fixture(t);
  const options = { root, checkOnly: true, run() { assert.fail("prepared builds must not query upstream"); } };
  assert.equal(prepareWirelessBattery(options).commit, original);
  cache(root, latest);
  assert.throws(() => prepareWirelessBattery(options), /active reader differs/);
  cache(root, original);
  writeFileSync(join(directory, "target/upstream/versions", original, "batteryhub-json.exe"), "tampered");
  assert.throws(() => prepareWirelessBattery(options), /integrity/);
});

test("preparation preserves a manually bumped plugin version and rolls the final digit at nine", (t) => {
  const { root, directory, files } = fixture(t, "0.2.9");
  assert.equal(prepareWirelessBattery({ root, refresh: true, run(command) {
    if (command === "git") return `${latest}\tHEAD`;
    cache(root, latest);
  } }).version, "0.3.0");
  const record = JSON.parse(readFileSync(join(directory, "upstream-release.json")));
  record.pluginVersion = "0.2.9";
  writeFileSync(join(directory, "upstream-release.json"), JSON.stringify(record));
  assert.equal(prepareWirelessBattery({ root, refresh: true, run: () => `${latest}\tHEAD` }).version, "0.3.0");
  assert.equal(JSON.parse(files()[3]).pluginVersion, "0.3.0");
});

test("invalid upstream responses and mismatched versions stop preparation", (t) => {
  const { root, directory, files } = fixture(t);
  const before = files();
  assert.throws(() => prepareWirelessBattery({ root, refresh: true, run: () => "not a revision" }), /resolve/);
  assert.deepEqual(files(), before);
  writeFileSync(join(directory, "Cargo.toml"), '[package]\nversion = "0.0.1"\n');
  assert.throws(() => prepareWirelessBattery({ root, run() { assert.fail("must validate versions first"); } }), /versions must agree/);
});

test("PowerShell updater builds the selected commit even when the default branch has moved", { skip: process.platform !== "win32" }, (t) => {
  const { root, directory } = fixture(t);
  const source = join(root, "source");
  mkdirSync(source);
  const git = (...args) => {
    const result = spawnSync("git", ["-C", source, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init");
  writeFileSync(join(source, "reader.txt"), "first revision");
  git("add", "reader.txt");
  git("commit", "-m", "first");
  const selected = git("rev-parse", "HEAD");
  writeFileSync(join(source, "reader.txt"), "second revision");
  git("commit", "-am", "second");
  assert.notEqual(git("rev-parse", "HEAD"), selected);
  cache(root, selected);
  writeFileSync(join(directory, "target/upstream/active.txt"), original);
  const script = fileURLToPath(new URL("../../plugins/wireless-battery/Update-Upstream.ps1", import.meta.url));
  const env = { ...process.env };
  delete env.PSModulePath;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Destination", join(directory, "target/upstream"), "-SourceDirectory", source, "-Revision", selected], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(directory, "target/upstream/active.txt"), "utf8").trim(), selected);
  assert.match(result.stdout, new RegExp(`Activated BatteryHub ${selected}`));
});
