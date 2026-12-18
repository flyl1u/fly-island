// Invoked synchronously by Tauri and makensis. This process never submits a signing request.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { msiNames } from "./msi-version.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const markers = { nsis: "__TAURI_BUNDLE_TYPE_VAR_NSS", msi: "__TAURI_BUNDLE_TYPE_VAR_MSI" };
const inner = ["nsis/fly-island.exe", "msi/fly-island.exe", "nsis/uninstall.exe"];
const tools = {
  nsis: ["NSISdl.dll", "StartMenu.dll", "System.dll", "nsDialogs.dll", "additional/nsis_tauri_utils.dll"]
    .map((file) => "nsis/x64/Plugins/x86-unicode/" + file),
  msi: ["wix/x64/wix/WixUIExtension.dll", "wix/x64/wix/WixUtilExtension.dll"],
};

function readFile(path) {
  if (!lstatSync(path).isFile() || !lstatSync(path).size || existsSync(path + ".sig")) {
    throw new Error("Invalid input or premature updater signature: " + basename(path));
  }
  return readFileSync(path);
}

function identify(path, bytes, { root, release, format, version }) {
  const name = relative(release, path).replaceAll("\\", "/");
  if (name === "fly-island.exe") {
    if (!bytes.includes(markers[format]) || bytes.includes(markers[format === "msi" ? "nsis" : "msi"]) ||
        bytes.includes("__TAURI_BUNDLE_TYPE_VAR_UNK")) throw new Error("Wrong or missing Tauri bundle marker");
    return format + "/" + name;
  }
  // makensis uses GetTempFileName("nst") for !uninstfinalize. Limit it to our own TEMP.
  // path.relative normalizes directory casing on Windows, including the drive letter.
  if (format === "nsis" && relative(resolve(root, "tmp"), dirname(path)) === "" && /^nst[a-f0-9]{1,4}\.tmp$/i.test(basename(path)) &&
      bytes.subarray(0, 2).toString() === "MZ" && bytes.includes("NullsoftInst")) return "nsis/uninstall.exe";
  if (tools[format].includes(name) || name === "WebView2Loader.dll") return null;
  const allowed = format === "msi" ? msiNames(version).map((suffix) => "fly-island" + suffix)
    : ["fly-island_" + version + "_x64-setup.exe"];
  if (allowed.some((file) => name === "bundle/" + format + "/" + file)) return "outer/" + basename(path);
  throw new Error("Unexpected signing callback: " + name);
}

export function callback(path, options) {
  const { root, phase, format } = options;
  if (!["collect", "replay"].includes(phase) || !Object.hasOwn(markers, format)) throw new Error("Invalid bundle phase or format");
  const bytes = readFile(path);
  const key = identify(resolve(path), bytes, options);
  if (!key) {
    console.log("Leaving known third-party tool unchanged: " + basename(path));
    return;
  }
  const log = join(root, phase + ".json");
  const events = existsSync(log) ? JSON.parse(readFileSync(log, "utf8")) : {};
  if (Object.hasOwn(events, key)) throw new Error("Duplicate callback: " + key);
  const before = hash(bytes);
  if (inner.includes(key)) {
    if (phase === "collect") {
      const out = join(root, "inner-unsigned", key);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, bytes, { flag: "wx" });
    } else {
      const expected = JSON.parse(readFileSync(join(root, "raw", "pre-sign-hashes.json"), "utf8"));
      if (expected[key] !== before) {
        throw new Error("Pre-sign hash changed for " + key + ". Check NSIS timestamps and other nondeterministic inputs.");
      }
      const signed = readFile(join(root, "inner-signed", key));
      if (hash(signed) === before) throw new Error("No signature added for " + key);
      writeFileSync(path, signed);
      if (hash(readFile(path)) !== hash(signed)) throw new Error("Replay failed for " + key);
    }
  }
  // The final two callbacks deliberately leave the installers unsigned for the second batch.
  events[key] = before;
  writeFileSync(log, JSON.stringify(events));
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Expected one signing target");
  callback(process.argv[2], {
    root: process.env.ISLAND_BUNDLE_ROOT, release: join(process.env.CARGO_TARGET_DIR, "release"),
    phase: process.env.ISLAND_PHASE, format: process.env.ISLAND_FORMAT, version: process.env.APP_VERSION,
  });
}
